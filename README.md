# Pasta da Família

App para guardar, achar e enviar documentos da família. Hospedado no Netlify (Functions, Database, Blobs e Identity).

## Configuração no Netlify
1. **Project configuration > Identity > Enable Identity**. Mantenha a confirmação por e-mail ligada: ela prova que a pessoa é dona do endereço.
2. Variável de ambiente `OWNER_EMAIL`: e-mail de quem administra. Sem ela, ninguém entra. Publique de novo depois de mudar.
3. No app, use "Criar conta" com esse e-mail. Em **Família**, adicione os outros.

## Desenvolvimento
- `npm run dev`: app local com usuário e dados fictícios, em memória.
- `npm test`: testes da API (permissões, arquivos, exclusão) e utilitários.
- `npm run build`: checagem de tipos e build.

## Onde fica o quê
- `server/api.ts`: toda a API e a regra de acesso. `netlify/functions/`: ligação com o Netlify.
- `src/`: interface. `netlify/database/migrations/`: banco (nunca edite uma migração já aplicada; crie outra).
- Arquivos são divididos em partes de 4 MB por causa do limite das Functions.
