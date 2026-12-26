# Voxel-3D

Site dos clientes (`/`), painel do dono (`/admin/`) e API, em um Cloudflare Worker com banco D1.

## Colocar no ar
1. Crie uma conta na Cloudflare.
2. Em Workers e Pages, crie uma aplicação importando este repositório do GitHub. Comando de deploy: `npx wrangler deploy`. O banco `loja3d` é criado no primeiro deploy.
3. Nas configurações do Worker, em variáveis e segredos, adicione o segredo `ADMIN_PASSWORD` com 12 caracteres ou mais. Sem ele, o painel e os pedidos ficam bloqueados.
4. Abra `/admin/`, entre e preencha Custos, Site, Estoque e Peças.

## Rodar no computador
Crie `.dev.vars` com `ADMIN_PASSWORD=senha-de-teste-local`, depois `npm install` e `npm run dev`.
Os testes (`npm test`) usam Playwright e precisam do banco local vazio: apague `.wrangler` antes.

## Modelos prontos
`public/modelos/` tem o 3DBenchy, em domínio público desde 2025 (NTI Group), e peças originais feitas para esta loja.
