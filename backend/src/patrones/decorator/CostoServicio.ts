// Patrón Decorator aplicado al costo de un servicio técnico. El costo se arma envolviendo un componente
// base con decoradores que agregan o modifican su total y su descripción, sin tocar la clase base.
// Ejemplo: new EnGarantia(new ConRepuestos(new ManoDeObra(50000), repuestos))

export type RepuestoCosto = { cantidad: number; precioUnitario: number };

// Interfaz Componente
export interface CostoServicio {
  total(): number;
  descripcion(): string;
}

// Componente concreto: la mano de obra del técnico
export class ManoDeObra implements CostoServicio {
  constructor(private readonly importe: number) {}
  total() { return this.importe; }
  descripcion() { return 'Mano de obra'; }
}

// Decorador base: delega todo en el componente que envuelve
export abstract class DecoradorCosto implements CostoServicio {
  constructor(protected readonly componente: CostoServicio) {}
  total() { return this.componente.total(); }
  descripcion() { return this.componente.descripcion(); }
}

// Decorador concreto: suma los repuestos usados en la reparación
export class ConRepuestos extends DecoradorCosto {
  constructor(componente: CostoServicio, private readonly repuestos: RepuestoCosto[]) { super(componente); }
  total() { return super.total() + this.repuestos.reduce((sum, r) => sum + r.cantidad * r.precioUnitario, 0); }
  descripcion() { return this.repuestos.length ? `${super.descripcion()} + repuestos` : super.descripcion(); }
}

// Decorador concreto: el equipo está en garantía, así que al cliente no se le cobra nada
export class EnGarantia extends DecoradorCosto {
  total() { return 0; }
  descripcion() { return `${super.descripcion()} (en garantía, sin cargo)`; }
}

// Arma la cadena de decoradores según los datos del servicio
export const costoDelServicio = (servicio: { enGarantia: boolean; costoManoObra: number; repuestos: RepuestoCosto[] }): CostoServicio => {
  let costo: CostoServicio = new ConRepuestos(new ManoDeObra(servicio.costoManoObra), servicio.repuestos);
  if (servicio.enGarantia) costo = new EnGarantia(costo);
  return costo;
};
