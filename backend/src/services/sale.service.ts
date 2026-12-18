import { TipoComprobante } from '@prisma/client';
import { prisma } from '../patrones/singleton/BaseDeDatos';
import { MEDIO_CUENTA_CORRIENTE, registrarCargo, saldoDeCliente } from './movement.service';
import { siguienteNumero } from './correlativo.service';
import { stock } from '../patrones/observer/StockObservable';
import { CobroFactory } from '../patrones/factory/CobroFactory';


const includeVenta = {
  detallesVenta: true,
  usuario: true,
  cliente: true,
};

// Valida ítems y cantidades, y unifica repetidos para chequear el stock contra la cantidad total pedida de cada producto
const unificarCantidades = (items: { productoId: number; cantidad: number }[]) => {
  const cantidades = new Map<number, number>();
  for (const item of items) {
    if (!Number.isInteger(item.cantidad) || item.cantidad <= 0)
      throw new Error('La cantidad de cada ítem debe ser un número entero mayor a 0');
    cantidades.set(item.productoId, (cantidades.get(item.productoId) ?? 0) + item.cantidad);
  }
  return cantidades;
};

// El precio y el total se calculan con los datos de la base: del frontend solo se aceptan producto y cantidad
export const createSale = async (
  usuarioId: number,
  items: { productoId: number; cantidad: number }[],
  medioPago: string,
  montoRecibido?: number | null,
  clienteId?: number | null,
  usarSaldo = true,
  tipoComprobante: TipoComprobante | 'PRESUPUESTO' = 'FACTURA',
) => {
  // Patrón Factory: valida el medio de pago antes de tocar nada (el presupuesto no se cobra)
  if (tipoComprobante !== 'PRESUPUESTO') CobroFactory.crear(medioPago);
  if (medioPago === MEDIO_CUENTA_CORRIENTE && !clienteId)
    throw new Error('Para vender a cuenta corriente hay que seleccionar un cliente');

  const cantidades = unificarCantidades(items);

  // El presupuesto solo calcula precios y totales para imprimir: no descuenta stock ni queda guardado
  if (tipoComprobante === 'PRESUPUESTO') {
    const cliente = clienteId ? await prisma.cliente.findUnique({ where: { id: clienteId } }) : null;
    if (clienteId && !cliente) throw new Error('Cliente no encontrado');

    const detallesVenta = [];
    for (const [productoId, cantidad] of cantidades) {
      const producto = await prisma.producto.findUnique({ where: { id: productoId }, include: { categoria: true } });
      if (!producto) throw new Error('Producto no encontrado');
      detallesVenta.push({ id: 0, ventaId: 0, productoId, cantidad, precioUnitario: producto.precio, nombreProducto: producto.nombre, codigoProducto: producto.codigo, producto });
    }
    const total = detallesVenta.reduce((sum, d) => sum + d.cantidad * d.precioUnitario, 0);
    const numero = await siguienteNumero('PRESUPUESTO');
    return {
      id: null, numero, total, tipoComprobante: 'PRESUPUESTO' as const, medioPago: null, montoRecibido: null,
      saldoAplicado: 0, usuarioId, clienteId: clienteId ?? null, creadoEn: new Date(),
      detallesVenta, cliente, usuario: await prisma.usuario.findUnique({ where: { id: usuarioId } }),
    };
  }

  // Todo en una transacción: si falla el descuento de stock de cualquier ítem, se revierte la venta entera
  const venta = await prisma.$transaction(async (tx) => {
    if (clienteId && !(await tx.cliente.findUnique({ where: { id: clienteId } })))
      throw new Error('Cliente no encontrado');

    const detalles = [];
    // Orden fijo por producto: evita bloqueos cruzados entre ventas y servicios que tocan los mismos artículos
    for (const [productoId, cantidad] of [...cantidades].sort((a, b) => a[0] - b[0])) {
      // Bloquea el producto: mientras tanto un servicio no puede reservar la misma unidad
      await tx.$queryRaw`SELECT id FROM productos WHERE id = ${productoId} FOR UPDATE`;
      const producto = await tx.producto.findUnique({ where: { id: productoId } });
      if (!producto) throw new Error('Producto no encontrado');
      if (!producto.activo) throw new Error(`"${producto.nombre}" no está disponible para la venta`);

      // Lo que está reservado para servicios técnicos (pedido y todavía no retirado) no se puede vender
      const pedidos = await tx.servicioRepuesto.findMany({ where: { productoId }, select: { cantidad: true, cantidadRetirada: true } });
      const reservado = pedidos.reduce((sum, r) => sum + r.cantidad - r.cantidadRetirada, 0);
      if (producto.stock - reservado < cantidad)
        throw new Error(`Stock insuficiente para "${producto.nombre}" (disponible: ${Math.max(producto.stock - reservado, 0)}${reservado > 0 ? `, ${reservado} reservado${reservado > 1 ? 's' : ''} para servicios técnicos` : ''})`);

      // Descuenta solo si alcanza el stock en ese momento, así dos ventas simultáneas no lo dejan negativo
      const { count } = await tx.producto.updateMany({
        where: { id: productoId, stock: { gte: cantidad } },
        data: { stock: { decrement: cantidad } },
      });
      if (count === 0)
        throw new Error(`Stock insuficiente para "${producto.nombre}" (disponible: ${producto.stock})`);

      detalles.push({ productoId, nombreProducto: producto.nombre, codigoProducto: producto.codigo, cantidad, precioUnitario: producto.precio });
    }

    const total = detalles.reduce((sum, d) => sum + d.cantidad * d.precioUnitario, 0);
    const numero = await siguienteNumero(tipoComprobante, tx);

    const nueva = await tx.venta.create({
      data: {
        numero,
        total,
        tipoComprobante,
        medioPago,
        montoRecibido: montoRecibido ?? null,
        usuarioId,
        clienteId: clienteId ?? null,
        detallesVenta: { create: detalles },
      },
      include: includeVenta,
    });

    if (!clienteId) return nueva;

    // Con cliente: la venta pasa por su cuenta corriente, que descuenta primero el saldo a favor
    const saldoAplicado = await registrarCargo(tx, {
      clienteId, tipo: 'VENTA', concepto: `Venta #${nueva.id}`, total, medioPago, usarSaldo, ventaId: nueva.id,
    });
    // El comprobante lleva el saldo de la cuenta corriente que quedó después de esta venta
    const saldoCliente = await saldoDeCliente(tx, clienteId);
    return tx.venta.update({ where: { id: nueva.id }, data: { saldoAplicado, saldoCliente }, include: includeVenta });
  });

  // Patrón Observer: se avisa recién cuando la transacción quedó confirmada
  await stock.notificar({ motivo: 'venta', productoIds: [...cantidades.keys()] });
  return venta;
};

export const getAll = () =>
  prisma.venta.findMany({ include: includeVenta, orderBy: { creadoEn: 'desc' } });

// Elimina el comprobante: devuelve el stock vendido y saca la deuda que había generado en la cuenta del cliente
export const remove = async (id: number) => {
  const productoIds = await prisma.$transaction(async (tx) => {
    const venta = await tx.venta.findUnique({ where: { id }, include: { detallesVenta: true } });
    if (!venta) throw new Error('Venta no encontrada');

    for (const d of venta.detallesVenta) {
      if (d.productoId !== null) await tx.producto.update({ where: { id: d.productoId }, data: { stock: { increment: d.cantidad } } });
    }

    await tx.movimientoCuenta.deleteMany({ where: { ventaId: id } });
    await tx.detalleVenta.deleteMany({ where: { ventaId: id } });
    await tx.venta.delete({ where: { id } });
    return venta.detallesVenta.map(d => d.productoId).filter((p): p is number => p !== null);
  });

  await stock.notificar({ motivo: 'anulacion', productoIds });
};
