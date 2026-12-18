import { Prisma } from '@prisma/client';
import { httpError } from '../../utils/http';

export const MEDIO_CUENTA_CORRIENTE = 'Cuenta Corriente';
export const MEDIOS_PAGO = ['Efectivo', 'Débito', 'Crédito', 'Transferencia', MEDIO_CUENTA_CORRIENTE] as const;

// Lo que una venta o un servicio técnico le carga a la cuenta del cliente al cobrarse
export type Cargo = {
  clienteId: number; tipo: 'VENTA' | 'SERVICIO'; concepto: string; total: number;
  usarSaldo: boolean; ventaId?: number; servicioId?: number;
  saldoAFavor: number; // saldo a favor que el cliente tiene en este momento
};

// Patrón Factory — producto abstracto: todo medio de pago sabe registrar su cobro en la cuenta corriente
// y devuelve cuánto saldo a favor del cliente se usó. Ventas y Servicio Técnico solo conocen esta clase.
export abstract class Cobro {
  constructor(readonly medio: string) {}

  abstract registrar(tx: Prisma.TransactionClient, cargo: Cargo): Promise<number>;
}

// Efectivo, débito, crédito o transferencia: el cliente paga en el momento. Solo queda en la cuenta
// la parte cubierta por su saldo a favor (si pidió usarlo); el resto no genera deuda.
export class CobroInmediato extends Cobro {
  async registrar(tx: Prisma.TransactionClient, cargo: Cargo) {
    const aplicado = cargo.usarSaldo ? Math.min(cargo.saldoAFavor, cargo.total) : 0;
    if (aplicado > 0) {
      await tx.movimientoCuenta.create({ data: {
        clienteId: cargo.clienteId, tipo: cargo.tipo, concepto: `${cargo.concepto} (saldo a favor aplicado)`,
        monto: aplicado, ventaId: cargo.ventaId, servicioId: cargo.servicioId,
      } });
    }
    return aplicado;
  }
}

// Cuenta corriente: se carga el total como deuda; si el cliente tenía saldo a favor, se descuenta solo
export class CobroCuentaCorriente extends Cobro {
  async registrar(tx: Prisma.TransactionClient, cargo: Cargo) {
    if (cargo.total > 0) {
      await tx.movimientoCuenta.create({ data: {
        clienteId: cargo.clienteId, tipo: cargo.tipo, concepto: cargo.concepto,
        monto: cargo.total, ventaId: cargo.ventaId, servicioId: cargo.servicioId,
      } });
    }
    return Math.min(cargo.saldoAFavor, cargo.total);
  }
}

// Patrón Factory — la fábrica: recibe el medio de pago elegido y devuelve el objeto Cobro que corresponde.
// Para sumar un medio nuevo (por ejemplo Mercado Pago) alcanza con una clase más y una línea acá.
export class CobroFactory {
  static crear(medioPago: string): Cobro {
    switch (medioPago) {
      case 'Efectivo':
      case 'Débito':
      case 'Crédito':
      case 'Transferencia':
        return new CobroInmediato(medioPago);
      case MEDIO_CUENTA_CORRIENTE:
        return new CobroCuentaCorriente(medioPago);
      default:
        throw httpError(400, `Medio de pago inválido: ${medioPago}`);
    }
  }
}
