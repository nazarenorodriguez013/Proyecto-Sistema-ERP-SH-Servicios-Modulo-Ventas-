import { getIO } from '../../socket';
import { prisma } from '../singleton/BaseDeDatos';
import * as notificaciones from '../../services/notification.service';
import { CambioStock, ObservadorStock } from './StockObservable';

// Observador concreto: las pantallas abiertas (Punto de Venta, catálogo, contador de reposición)
// refrescan el stock en tiempo real por Socket.io
export class PantallasEnTiempoReal implements ObservadorStock {
  actualizar() {
    getIO()?.emit('stock-actualizado');
  }
}

// Observador concreto: cuando una venta o un retiro deja un producto en su stock mínimo o por debajo,
// avisa al depósito con una notificación en la campana (área Inventario).
// Para no repetir el mismo aviso en cada venta, no se vuelve a avisar del mismo producto en 24 horas.
export class AlertaStockBajo implements ObservadorStock {
  static readonly TITULO = 'Stock bajo';
  private static readonly MOTIVOS = new Set(['venta', 'retiro']);
  private static readonly VENTANA_MS = 24 * 60 * 60 * 1000;

  async actualizar(cambio: CambioStock) {
    if (!AlertaStockBajo.MOTIVOS.has(cambio.motivo) || cambio.productoIds.length === 0) return;
    const productos = await prisma.producto.findMany({ where: { id: { in: cambio.productoIds }, activo: true } });
    const desde = new Date(Date.now() - AlertaStockBajo.VENTANA_MS);

    for (const p of productos) {
      if (p.stock > p.stockMinimo) continue;
      const prefijo = `${p.codigo} · `;
      const yaAvisado = await prisma.notificacion.count({
        where: { titulo: { startsWith: AlertaStockBajo.TITULO }, mensaje: { startsWith: prefijo }, creadoEn: { gte: desde } },
      });
      if (yaAvisado) continue;
      await notificaciones.crear({
        area: 'INVENTARIO',
        titulo: `${AlertaStockBajo.TITULO} · ${p.tipoProducto === 'MAQUINARIA' ? 'Maquinaria' : 'Repuesto'}`,
        mensaje: `${prefijo}${p.nombre}: quedan ${p.stock} (mínimo ${p.stockMinimo}). Hay que reponer`,
      });
    }
  }
}
