// Patrón Observer aplicado al stock (regla de negocio f): cada vez que cambia el stock de uno o más productos,
// el sujeto avisa a todos los observadores suscriptos. Quien descuenta stock (una venta, un retiro de repuestos)
// no sabe quién escucha: sumar o quitar un observador no cambia ninguna de esas operaciones.

export type MotivoCambioStock = 'venta' | 'anulacion' | 'retiro' | 'devolucion' | 'catalogo' | 'importacion';

export type CambioStock = { motivo: MotivoCambioStock; productoIds: number[] };

// Interfaz Observador
export interface ObservadorStock {
  actualizar(cambio: CambioStock): void | Promise<void>;
}

// Sujeto
export class StockObservable {
  private observadores: ObservadorStock[] = [];

  suscribir(observador: ObservadorStock) {
    if (!this.observadores.includes(observador)) this.observadores.push(observador);
  }

  desuscribir(observador: ObservadorStock) {
    this.observadores = this.observadores.filter(o => o !== observador);
  }

  // Se llama recién cuando la transacción quedó confirmada. Un observador que falla no debe tirar abajo
  // la operación que ya se guardó (la venta existe aunque no se haya podido avisar), así que se registra y se sigue.
  async notificar(cambio: CambioStock) {
    for (const observador of this.observadores) {
      try {
        await observador.actualizar(cambio);
      } catch (err) {
        console.error('[stock] un observador falló:', err);
      }
    }
  }

  cantidadDeObservadores() {
    return this.observadores.length;
  }
}

// El sujeto del sistema: los observadores se suscriben al arrancar el servidor (src/index.ts)
export const stock = new StockObservable();
