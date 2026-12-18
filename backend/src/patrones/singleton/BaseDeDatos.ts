import { PrismaClient } from '@prisma/client';

// Patrón Singleton: una única conexión a PostgreSQL compartida por todo el backend.
// Antes cada service creaba su propio PrismaClient, y cada uno abría su propio pool de conexiones.
// Con el constructor privado nadie puede crear otra instancia: siempre se pide con BaseDeDatos.obtenerInstancia().
export class BaseDeDatos {
  private static instancia: PrismaClient | null = null;

  private constructor() {}

  static obtenerInstancia(): PrismaClient {
    if (!BaseDeDatos.instancia) BaseDeDatos.instancia = new PrismaClient();
    return BaseDeDatos.instancia;
  }
}

// Atajo para los services: `import { prisma } from '../patrones/singleton/BaseDeDatos'`
export const prisma = BaseDeDatos.obtenerInstancia();
