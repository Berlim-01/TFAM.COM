# TFAM.COM

Projeto full-stack responsivo. Criado por YAMADA.

## Requisitos
- Node.js 20+
- npm

## Rodar localmente
```bash
npm install
cp .env.example .env
npm start
```
Abra http://localhost:3000. O SQLite é criado automaticamente em `data/tfam.sqlite` (ou em `DATABASE_PATH`).

## Recursos incluídos
- Feed compartilhado com criação, edição, exclusão, curtidas e comentários.
- Identidade de visitante anônima por cookie assinado (sem cadastro obrigatório).
- Perfis públicos e pesquisa de pessoas/publicações.
- Jogos jogáveis no navegador e gravação de pontuação/XP no servidor.
- Área musical com pesquisa Jamendo opcional (configure `JAMENDO_CLIENT_ID`) e player HTML5 para faixas licenciadas retornadas pela API.
- TV com diretórios de canais oficiais; links externos quando não há autorização/compatibilidade de incorporação.
- TFAM ANIME direciona à Pluto TV oficial; não cria streams, nem promete catálogo/embeds não documentados.
- TFAM IA é somente uma área visual, explicitamente sem backend de IA.

## Persistência e identidade
As ações sociais são gravadas no SQLite do servidor e compartilhadas entre visitantes. Cada navegador recebe um identificador anônimo assinado em cookie HttpOnly. Isso evita pedir cadastro, mas **não é autenticação forte**: limpar cookies troca a identidade e não há recuperação de conta. Para uma rede social pública de produção, implemente login/verificação, moderação e política de privacidade antes de escalar.

## Música e vídeo
A pesquisa Jamendo só funciona após configurar `JAMENDO_CLIENT_ID` de uma conta/API autorizada. O player toca somente URLs de áudio retornadas pela API. Sem credencial, a área explica como habilitar a integração. A TV e o anime usam links oficiais; o site não extrai nem hospeda transmissões. A disponibilidade e as permissões de embed dependem de cada fornecedor e região.

## Publicar no GitHub
1. Crie o repositório `TFAM.COM` em https://github.com/Berlim-01/TFAM.COM (vazio).
2. Extraia o ZIP, abra o terminal na pasta do projeto e execute:
```bash
git init
git add .
git commit -m "Initial TFAM project"
git branch -M main
git remote add origin https://github.com/Berlim-01/TFAM.COM.git
git push -u origin main
```

## Publicar no Render
1. Entre em https://render.com e conecte o GitHub. O blueprint usa o plano Starter porque o SQLite precisa de disco persistente; instâncias gratuitas do Render não oferecem disco persistente.
2. New → Blueprint (selecione o repositório) para usar `render.yaml`, ou crie um Web Service manualmente.
3. Build: `npm install`; Start: `npm start`; Health check: `/api/health`.
4. O blueprint cria disco persistente em `/var/data`. Não remova o disco: SQLite depende dele para persistir após deploys.
5. O blueprint gera `COOKIE_SECRET` automaticamente. Opcionalmente configure `JAMENDO_CLIENT_ID` nas Environment Variables.
6. Após deploy, abra a URL `.onrender.com`.

## Testes rápidos
```bash
npm run check
npm install
npm start
```
Depois teste `/api/health`, publique no feed, curta, comente e conclua uma partida. O banco é local ao servidor; para múltiplas instâncias/escala horizontal, migre para PostgreSQL.

## Segurança / produção
Helmet, limites de requisição, validação de tamanho, escaping no frontend, consultas parametrizadas e cookies assinados estão incluídos. Antes de abrir ao público, configure domínio/HTTPS, backup do disco, moderação/denúncia, termos, privacidade e autenticação real.
