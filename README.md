# Monthly Bills

Aplicação web em React para controlar contas mensais, compras e cartões de crédito, real por real.

## Regras da prévia

- Janela móvel de **13 meses**: mês atual + próximos 12 meses.
- Meses passados saem do aplicativo; o saldo positivo ou negativo do mês que sai é transportado para o mês seguinte.
- Valores podem ser cadastrados, editados e excluídos como:
  - fixos mensais;
  - pontuais;
  - por uma quantidade definida de meses.
- Compras podem ser em dinheiro/à vista, crédito à vista ou crédito parcelado.
- Compra parcelada é cadastrada uma única vez, com valor total, data e quantidade de parcelas; o aplicativo distribui as parcelas e calcula o mês final.
- Compras futuras podem ser cadastradas com a data pretendida.
- Em todos os cartões, compra no crédito depois do dia 1 cai na fatura do mês seguinte.
- A seção de cartões calcula limite usado e restante de cada cartão e do total.
- Na seção de cartões, cada cartão mostra sua fatura do mês selecionado (com exclusão de uma parcela específica) e a lista de compras do cartão (com edição e exclusão da compra inteira).
- Qualquer valor ou compra pode ser marcado como feito, editado ou excluído.
- Excluir uma ocorrência gerada (ex.: uma parcela específica) apaga só aquele mês, sem apagar as outras parcelas/meses. Excluir o lançamento inteiro é uma ação separada, dentro da edição.
- Cada mês mostra sua estatística: saldo anterior, entradas, saídas, resultado, saldo final, feito e pendente.

## Dados

Nesta prévia, os dados ficam salvos no navegador (`localStorage`), sem login. A tela permite exportar e importar um backup em JSON.

## Desenvolvimento

```bash
npm install
npm run dev
npm test
npm run build
```

O workflow em `.github/workflows/deploy.yml` publica o build no GitHub Pages a cada envio para a branch `main`.
