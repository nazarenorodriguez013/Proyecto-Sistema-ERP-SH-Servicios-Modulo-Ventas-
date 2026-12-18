// Pruebas unitarias de los patrones de diseño del backend (Singleton, Factory, Observer y Decorator).
// No necesitan base de datos: la transacción se reemplaza por un objeto falso que anota lo que se guarda.
//
//   cd backend && npm test
//
// Corren sobre el código compilado (dist/), así se prueba exactamente lo que se despliega.
const { test, describe } = require('node:test')
const assert = require('node:assert/strict')

const { BaseDeDatos } = require('../dist/patrones/singleton/BaseDeDatos')
const { NumeradorComprobantes } = require('../dist/patrones/singleton/NumeradorComprobantes')
const { CobroFactory, Cobro, CobroInmediato, CobroCuentaCorriente, MEDIOS_PAGO } = require('../dist/patrones/factory/CobroFactory')
const { StockObservable } = require('../dist/patrones/observer/StockObservable')
const { ManoDeObra, ConRepuestos, EnGarantia, DecoradorCosto, costoDelServicio } = require('../dist/patrones/decorator/CostoServicio')

// Transacción falsa: guarda los movimientos que se crearían en la cuenta corriente
const txFalsa = () => {
  const creados = []
  return { creados, movimientoCuenta: { create: async ({ data }) => { creados.push(data); return data } } }
}
// Contador falso de la tabla correlativos
const contadorFalso = () => {
  const ultimos = {}
  return { correlativo: { upsert: async ({ where }) => ({ ultimoNumero: (ultimos[where.tipo] = (ultimos[where.tipo] ?? 0) + 1) }) } }
}
const cargo = (extra = {}) => ({ clienteId: 1, tipo: 'VENTA', concepto: 'Venta #1', total: 1000, usarSaldo: true, ventaId: 1, saldoAFavor: 0, ...extra })

describe('Singleton', () => {
  test('la conexión a la base es siempre la misma instancia', () => {
    assert.equal(BaseDeDatos.obtenerInstancia(), BaseDeDatos.obtenerInstancia())
  })
  test('el numerador de comprobantes es una única instancia', () => {
    assert.equal(NumeradorComprobantes.obtenerInstancia(), NumeradorComprobantes.obtenerInstancia())
  })
  test('numera en forma correlativa e independiente por tipo de comprobante', async () => {
    const n = NumeradorComprobantes.obtenerInstancia(), db = contadorFalso()
    assert.equal(await n.siguiente('FACTURA', db), 1)
    assert.equal(await n.siguiente('FACTURA', db), 2)
    assert.equal(await n.siguiente('REMITO', db), 1)
  })
  test('ventas y servicios comparten la numeración: 100 facturas sin números repetidos', async () => {
    const db = contadorFalso()
    const numeros = await Promise.all(Array.from({ length: 100 }, () => NumeradorComprobantes.obtenerInstancia().siguiente('FACTURA', db)))
    assert.equal(new Set(numeros).size, 100)
  })
})

describe('Factory', () => {
  test('crea el cobro que corresponde a cada medio de pago', () => {
    for (const medio of ['Efectivo', 'Débito', 'Crédito', 'Transferencia']) assert.ok(CobroFactory.crear(medio) instanceof CobroInmediato, medio)
    assert.ok(CobroFactory.crear('Cuenta Corriente') instanceof CobroCuentaCorriente)
  })
  test('todo lo que devuelve la fábrica es un Cobro y conoce su medio', () => {
    for (const medio of MEDIOS_PAGO) {
      const cobro = CobroFactory.crear(medio)
      assert.ok(cobro instanceof Cobro)
      assert.equal(cobro.medio, medio)
    }
  })
  test('rechaza un medio de pago que no existe', () => {
    assert.throws(() => CobroFactory.crear('Cheque'), e => e.status === 400)
  })
  test('cuenta corriente: carga el total como deuda', async () => {
    const tx = txFalsa()
    const aplicado = await CobroFactory.crear('Cuenta Corriente').registrar(tx, cargo())
    assert.equal(aplicado, 0)
    assert.equal(tx.creados.length, 1)
    assert.equal(tx.creados[0].monto, 1000)
  })
  test('cuenta corriente con saldo a favor: informa cuánto saldo se usó', async () => {
    assert.equal(await CobroFactory.crear('Cuenta Corriente').registrar(txFalsa(), cargo({ saldoAFavor: 300 })), 300)
  })
  test('pago inmediato sin saldo a favor: no genera deuda', async () => {
    const tx = txFalsa()
    assert.equal(await CobroFactory.crear('Efectivo').registrar(tx, cargo()), 0)
    assert.equal(tx.creados.length, 0)
  })
  test('pago inmediato con saldo a favor: descuenta el saldo y registra solo esa parte', async () => {
    const tx = txFalsa()
    assert.equal(await CobroFactory.crear('Transferencia').registrar(tx, cargo({ saldoAFavor: 400 })), 400)
    assert.equal(tx.creados[0].monto, 400)
    assert.match(tx.creados[0].concepto, /saldo a favor aplicado/)
  })
  test('pago inmediato sin usar el saldo a favor: no lo toca', async () => {
    const tx = txFalsa()
    assert.equal(await CobroFactory.crear('Débito').registrar(tx, cargo({ saldoAFavor: 400, usarSaldo: false })), 0)
    assert.equal(tx.creados.length, 0)
  })
})

describe('Observer', () => {
  const espia = () => { const o = { recibidos: [], actualizar(c) { o.recibidos.push(c) } }; return o }

  test('notifica a todos los observadores suscriptos', async () => {
    const stock = new StockObservable(), a = espia(), b = espia()
    stock.suscribir(a); stock.suscribir(b)
    await stock.notificar({ motivo: 'venta', productoIds: [4] })
    assert.deepEqual(a.recibidos, [{ motivo: 'venta', productoIds: [4] }])
    assert.equal(b.recibidos.length, 1)
  })
  test('un observador desuscripto deja de recibir avisos', async () => {
    const stock = new StockObservable(), a = espia()
    stock.suscribir(a)
    await stock.notificar({ motivo: 'venta', productoIds: [1] })
    stock.desuscribir(a)
    await stock.notificar({ motivo: 'venta', productoIds: [1] })
    assert.equal(a.recibidos.length, 1)
  })
  test('no suscribe dos veces al mismo observador', () => {
    const stock = new StockObservable(), a = espia()
    stock.suscribir(a); stock.suscribir(a)
    assert.equal(stock.cantidadDeObservadores(), 1)
  })
  test('si un observador falla, los demás igual se enteran', async () => {
    const stock = new StockObservable(), b = espia()
    const original = console.error; console.error = () => {}
    try {
      stock.suscribir({ actualizar() { throw new Error('falla') } }); stock.suscribir(b)
      await stock.notificar({ motivo: 'retiro', productoIds: [2] })
    } finally { console.error = original }
    assert.equal(b.recibidos.length, 1)
  })
})

describe('Decorator', () => {
  const repuestos = [{ cantidad: 2, precioUnitario: 15000 }, { cantidad: 1, precioUnitario: 8000 }]

  test('la mano de obra sola es el componente base', () => {
    assert.equal(new ManoDeObra(50000).total(), 50000)
  })
  test('ConRepuestos suma los repuestos a la mano de obra', () => {
    const costo = new ConRepuestos(new ManoDeObra(50000), repuestos)
    assert.equal(costo.total(), 88000)
    assert.equal(costo.descripcion(), 'Mano de obra + repuestos')
  })
  test('EnGarantía deja el total en cero sin perder la descripción', () => {
    const costo = new EnGarantia(new ConRepuestos(new ManoDeObra(50000), repuestos))
    assert.equal(costo.total(), 0)
    assert.match(costo.descripcion(), /garantía/)
  })
  test('los decoradores son también un CostoServicio y no modifican el componente original', () => {
    const base = new ManoDeObra(50000)
    const decorado = new ConRepuestos(base, repuestos)
    assert.ok(decorado instanceof DecoradorCosto)
    assert.equal(base.total(), 50000)
  })
  test('costoDelServicio arma la cadena según el servicio', () => {
    assert.equal(costoDelServicio({ enGarantia: false, costoManoObra: 50000, repuestos }).total(), 88000)
    assert.equal(costoDelServicio({ enGarantia: true, costoManoObra: 50000, repuestos }).total(), 0)
    assert.equal(costoDelServicio({ enGarantia: false, costoManoObra: 0, repuestos: [] }).total(), 0)
  })
})
