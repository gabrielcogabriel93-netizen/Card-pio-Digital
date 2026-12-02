import { describe, it, expect } from 'vitest'
import { STORE_OFFLINE, whatsAppOrderText } from './whatsappOrderText'

describe('pedido pelo WhatsApp quando a loja está fora do ar', () => {
  it('escreve itens, total, nome, entrega e pagamento', () => {
    const t = whatsAppOrderText({
      items: [{ quantity: 2, name: 'Pizza Calabresa', variations: ['Grande', 'Borda recheada'], total: 99.8 }, { quantity: 1, name: 'Refri 2L', total: 12 }],
      total: 111.8, customerName: 'Ana', orderType: 'delivery',
      address: { street: 'Rua das Flores', number: '120', neighborhood: 'Centro', reference: 'portão azul' }, paymentLabel: 'Dinheiro', notes: 'sem cebola',
    })
    expect(t).toBe([
      'Olá! Quero fazer um pedido:', '',
      '2x Pizza Calabresa (R$ 99,80)', '   - Grande', '   - Borda recheada', '1x Refri 2L (R$ 12,00)', '',
      'Total dos itens: R$ 111,80', 'Nome: Ana', 'Entrega: Rua das Flores, 120 · Centro', 'Referência: portão azul', 'Pagamento: Dinheiro', 'Obs.: sem cebola',
    ].join('\n'))
  })
  it('reconhece a mensagem do servidor', () => {
    expect(STORE_OFFLINE.test('Esta loja não está recebendo pedidos online no momento.')).toBe(true)
    expect(STORE_OFFLINE.test('A loja está fechada agora.')).toBe(false)
  })
})
