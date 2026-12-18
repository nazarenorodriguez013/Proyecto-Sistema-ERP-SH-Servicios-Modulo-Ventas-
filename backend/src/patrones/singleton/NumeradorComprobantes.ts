import { PrismaClient, Prisma } from '@prisma/client';
import { prisma } from './BaseDeDatos';

export type TipoNumerado = 'FACTURA' | 'REMITO' | 'PRESUPUESTO';

// Patrón Singleton: un único numerador de comprobantes para Ventas y Servicios Técnicos (regla de negocio l).
// Si cada área tuviera su propio numerador, una factura de venta y una de servicio podrían salir con el mismo número.
// El contador vive en la tabla `correlativos`: el upsert con incremento es una sola operación atómica,
// así que dos comprobantes generados al mismo tiempo nunca se llevan el mismo número.
export class NumeradorComprobantes {
  private static instancia: NumeradorComprobantes | null = null;

  private constructor() {}

  static obtenerInstancia(): NumeradorComprobantes {
    if (!NumeradorComprobantes.instancia) NumeradorComprobantes.instancia = new NumeradorComprobantes();
    return NumeradorComprobantes.instancia;
  }

  // Dentro de una transacción se pasa `tx`, así el número se confirma o se revierte junto con el comprobante
  async siguiente(tipo: TipoNumerado, tx: Prisma.TransactionClient | PrismaClient = prisma): Promise<number> {
    const contador = await tx.correlativo.upsert({
      where: { tipo },
      update: { ultimoNumero: { increment: 1 } },
      create: { tipo, ultimoNumero: 1 },
    });
    return contador.ultimoNumero;
  }
}
