import { PrismaClient, Prisma } from '@prisma/client';
import { NumeradorComprobantes, TipoNumerado } from '../patrones/singleton/NumeradorComprobantes';

// Siguiente número de la secuencia de un tipo de comprobante (Factura, Remito o Presupuesto), compartida
// entre Ventas y Servicios Técnicos. Delega en el numerador único del sistema (patrón Singleton).
export const siguienteNumero = (tipo: TipoNumerado, tx?: Prisma.TransactionClient | PrismaClient): Promise<number> =>
  NumeradorComprobantes.obtenerInstancia().siguiente(tipo, tx);
