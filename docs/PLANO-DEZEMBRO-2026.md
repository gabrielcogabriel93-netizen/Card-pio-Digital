# Plano de implementação · Dezembro/2026

Pedidos dos lojistas (caixa, taxa do motoboy, editar pedido, pedido por
telefone, motoboys), mensalidade por Pix e as melhorias sugeridas na
revisão de 02/12. Cada entrega tem migration própria, testes de banco,
testes unitários, verificação no navegador e commit separado. Nada é
removido: tudo o que existe continua funcionando igual.

Regras para todas as entregas
- Regra de dinheiro, estoque e status sempre no banco (funções
  SECURITY DEFINER com checagem de dono), nunca só na tela.
- Mudança em função antiga: CREATE OR REPLACE com o mesmo nome e
  parâmetros (as telas antigas continuam funcionando durante o deploy).
- Coluna nova sempre opcional (NULL ou com padrão).
- Textos para o lojista em português simples; erro diz o que fazer.
- Celular primeiro: todo fluxo novo testado em 390 px.

## Entrega A · Proteção contra bloqueio (migration 063)
Problema: o teste da Mega Massa terminou às 21h de sábado (meia-noite
UTC), sem carência e sem aviso; clientes foram barrados.
1. Vencimento = fim do dia (23h59) no horário da loja.
2. Carência de 3 dias; o bloqueio só começa às 10h do dia seguinte à
   carência (nunca à noite).
3. `get_my_subscription_status` devolve vencimento, carência e
   início do bloqueio; faixa no painel: amarela (7 dias antes), laranja
   (vence hoje), vermelha (em carência, com a hora do bloqueio).
4. Admin: data escolhida vira "até o fim desse dia" no horário de
   Brasília.
5. Avisos automáticos (cron já existente, 1 por dia): notificação no
   celular do lojista em D-7, D-3, D-1, D0 e na carência; alerta para o
   dono da plataforma em D-1, D0 e na carência.
6. Cliente nunca fica sem saída: loja bloqueada mostra "A loja está
   atendendo pelo WhatsApp", com o pedido já escrito na mensagem.
7. Bloqueio deixa de ser "crítico" nos logs.

## Entrega B · Motoboys, taxa separada e link do motoboy (migration 064)
1. Aba Motoboys: nome, WhatsApp, ativo, forma de pagamento (taxa
   cheia do pedido, valor fixo por entrega, ou diária + valor por
   entrega), motoboy padrão (atribuído sozinho a toda entrega).
2. Pedidos: chip do motoboy no card; no detalhe, escolher/trocar o
   motoboy e "Enviar para o motoboy" (WhatsApp com o pedido formatado:
   cliente, telefone, endereço, referência, mapa, itens, total, forma de
   pagamento, troco a levar, observações e o link do motoboy). Depois:
   "Enviado às 20:31 para Carlos". Pedido alterado depois do envio pede
   reenvio.
3. Link do motoboy (sem login, só aquela entrega): "Saí para entrega"
   e "Entreguei". Atualiza o acompanhamento do cliente (com
   notificação) e o painel, e registra os horários.
4. Repasse automático: cada entrega guarda o valor do motoboy pela regra
   dele (recalculado se a taxa mudar no aceite).
5. Acerto: por motoboy e período; entregas, taxas, diárias, total;
   "Pagar acerto" lança a saída no Financeiro e marca as entregas.
6. Financeiro: entradas separadas em "Produtos" e "Taxas de entrega";
   saídas "Repasse a motoboys"; card "A pagar aos motoboys".
7. Relatórios: entregas por motoboy (quantidade, repasse, tempo médio
   da saída à entrega, nota média) e por bairro (entregas, taxa média,
   tempo médio); custo do frete grátis.
8. Comanda impressa mostra o entregador.

## Entrega C · Caixa e Pedido por telefone (migration 065)
1. Caixa: abrir com fundo de troco; sangria e suprimento com motivo;
   resumo ao vivo por forma de pagamento; fechar digitando o contado
   (diferença na hora); comprovante para a térmica; histórico;
   "Enviar resumo para o meu WhatsApp".
2. Dinheiro esperado = fundo + vendas em dinheiro + suprimentos −
   sangrias − repasses pagos em dinheiro pelo caixa.
3. Pagamento dividido (ex.: parte Pix, parte dinheiro) no PDV e na
   troca de forma de pagamento do pedido; o caixa soma cada parte.
4. "Outro" passa a se chamar "Outro (vale-refeição etc.)" e aparece
   numa linha própria no caixa.
5. Pedido por telefone no Balcão/PDV: Retirada ou Entrega; cliente
   reconhecido pelo telefone (nome, endereços salvos, últimos pedidos);
   bairro com taxa automática (mesma regra do cardápio, frete grátis
   acima do valor); entra na fila com motoboy padrão; botão "Enviar
   acompanhamento no WhatsApp" do cliente.

## Entrega D · Editar pedido e mensalidade por Pix (migrations 066 e 067)
1. Editar pedido (até sair para entrega): quantidade, remover,
   adicionar item (mesma ficha do cardápio, com opções e pizza), trocar
   endereço, taxa, forma de pagamento e observação. Total recalculado
   pelo servidor; estoque devolvido e baixado de novo; Financeiro
   ajustado; cupom/aniversário recalculados.
2. Histórico do pedido ("20:15 · Calabresa → Portuguesa, +R$ 4,00");
   cliente notificado; o link mostra "Pedido atualizado pela loja";
   comanda reimpressa com "ALTERADO"; motoboy marcado para reenvio.
3. Pedido pago no Pix automático: aviso antes de salvar (diferença a
   cobrar ou devolver por fora).
4. Mensalidade por Pix (Mercado Pago, credenciais da plataforma): em
   Planos, escolher plano e pagar mensal ou anual (12 meses pelo preço
   de 10). QR Code + copia e cola + confirmação automática na tela.
   Pagou: libera na hora e soma os dias ao vencimento atual.
   Desconto de campanha respeitado. Histórico de pagamentos.
5. Comissão do divulgador no Pix: registrada como "a pagar"; o dono da
   plataforma marca como paga no admin.
6. Admin: lista de vencimentos (vence em 7 dias, em carência,
   bloqueadas, pagas por Pix/cartão).

## Entrega E · Atualização do Next.js
Depois das entregas A–D, em branch própria, com o teste de fumaça de
todas as páginas.

## Entrega final
Mensagem para os lojistas com as novidades e como usar cada uma.
