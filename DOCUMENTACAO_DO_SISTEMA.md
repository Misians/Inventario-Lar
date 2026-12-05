# Documentação do sistema — Inventário LAR

Este guia descreve o funcionamento atual do Inventário LAR, os perfis de usuário, as permissões aplicadas no Firestore e as principais limitações operacionais. A implementação das autorizações está em [`firestore.rules`](./firestore.rules); se esta documentação e as regras divergirem, as regras publicadas no Firebase determinam o que é permitido.

## 1. Visão geral

O Inventário LAR é uma aplicação web para organizar:

- contas e aprovações de acesso ao laboratório;
- inventário de equipamentos e retiradas/devoluções;
- reservas da impressora 3D;
- projetos, líderes, filiações e links de documentos;
- diretório de pessoas aprovadas;
- preferências de interface e relatórios.

### Tecnologias e responsabilidades

- **React, TypeScript e Vite:** interface web.
- **Firebase Authentication:** contas de e-mail e senha, confirmação de e-mail e tokens de sessão.
- **Cloud Firestore:** perfis, solicitações, equipamentos, empréstimos, reservas e projetos.
- **Firestore Security Rules:** autorização dos dados no servidor. A interface esconde ações que o perfil não deve usar, mas a interface não substitui as regras.
- **GitHub Pages:** hospedagem estática da aplicação. As variáveis web do Firebase são incorporadas no build; o `.env` local não é enviado automaticamente para o GitHub Actions.

Não há JWT fixo ou segredo JWT próprio do sistema. O Firebase Authentication emite e renova os tokens. A configuração web do Firebase identifica o projeto; as regras do Firestore controlam o acesso aos dados. Nunca coloque chaves de service account no frontend.

## 2. Perfis e estados

O campo `account_role` de `profiles/{UID}` identifica um dos seguintes perfis:

| Perfil | Descrição |
|---|---|
| `aluno` | Pessoa aprovada que usa o inventário, solicita reservas e pede filiação a projetos. |
| `professor` | Pessoa aprovada que, além das funções de usuário, gerencia equipamentos, projetos, reservas e pedidos de acesso de alunos. |
| `administrador` | Perfil de gestão. Pode aprovar professores e realizar as operações de gestão disponíveis aos professores. |

Uma conta também precisa estar com `status: "approved"` para usar as áreas autenticadas. Um usuário com conta no Authentication, mas sem perfil aprovado, ainda não tem acesso ao sistema.

### Fluxo de cadastro e aprovação

1. A pessoa informa nome, matrícula, e-mail, senha e solicita perfil de aluno ou professor.
2. O Firebase Authentication cria a conta.
3. O app grava `access_requests/{UID}` com estado `pending` e envia o e-mail de confirmação.
4. A pessoa confirma o endereço de e-mail. A confirmação, por si só, não aprova a solicitação.
5. Um professor aprovado revisa solicitações de alunos; um administrador revisa solicitações de professores.
6. Ao aprovar, o sistema vincula a matrícula ao UID em `matriculas/{matrícula}` e marca o pedido como `approved`.
7. Após a confirmação do e-mail, o usuário entra ou atualiza a tela de acesso. O app cria `profiles/{UID}` e sincroniza `public_profiles/{UID}`.
8. A pessoa passa a acessar o app com as permissões de seu perfil.

Se a solicitação for recusada, a matrícula não é vinculada. O usuário deve falar com a equipe do laboratório para resolver o acesso. Uma matrícula já vinculada a outra conta não pode ser aprovada de novo pelo fluxo normal.

### Senha e sessão

- O cadastro exige senha entre 12 e 72 caracteres.
- Login e recuperação de senha usam Firebase Authentication e e-mail.
- A sessão pode continuar autenticada mesmo enquanto o acesso está pendente; isso não concede acesso aos dados protegidos.
- A troca de senha fica em **Configurações → Minha conta**.
- Perder acesso ao e-mail pode impedir confirmação e recuperação de senha; o administrador do Firebase deve tratar esses casos.

## 3. Matriz de permissões

Legenda:

- **Sim:** disponível ao perfil autenticado e aprovado.
- **Próprio:** somente os registros pertencentes ao usuário.
- **Membro aprovado:** apenas quando sua filiação ao projeto está aprovada.
- **Não:** não permitido pelas regras atuais.

| Recurso / ação | Aluno | Professor | Administrador |
|---|---:|---:|---:|
| Entrar e ver dados básicos do app | Sim | Sim | Sim |
| Ver inventário de equipamentos | Sim | Sim | Sim |
| Retirar equipamento disponível | Próprio | Próprio | Próprio |
| Ver histórico de retiradas | Próprio | Todos | Todos |
| Devolver retirada | Própria | Própria ou de qualquer usuário | Própria ou de qualquer usuário |
| Cadastrar novo equipamento pela interface | Não | Sim | Sim |
| Editar ou excluir equipamento | Não | Não disponível na interface atual | Não disponível na interface atual |
| Solicitar reserva da impressora | Sim | Sim | Sim |
| Ver reservas | Próprias | Todas | Todas |
| Aprovar ou recusar reserva pendente | Não | Sim | Sim |
| Consultar estoque de filamentos | Sim | Sim | Sim |
| Cadastrar filamentos, atualizar saldo e marcá-los como esgotados | Não | Sim | Sim |
| Ver diretório de usuários aprovados | Sim | Sim | Sim |
| Ver nome, matrícula, perfil e filiações no diretório | Sim | Sim | Sim |
| Ver dados de e-mail dos perfis públicos aprovados | Sim | Sim | Sim |
| Criar e alterar projetos | Não | Sim, com liderança própria | Sim, selecionando professor aprovado como líder |
| Excluir projetos | Não | Sim | Sim |
| Solicitar filiação a projetos | Sim | Não se aplica | Não se aplica |
| Ver documentos de projeto | Membro aprovado | Sim | Sim |
| Adicionar, alterar ou excluir links de documentos | Não | Sim | Sim |
| Revisar pedidos de filiação e gerenciar membros | Não | Sim | Sim |
| Ajustar configurações pessoais da interface | Próprias | Próprias | Próprias |
| Consultar solicitações de acesso pendentes | Não | Pedidos de alunos | Pedidos de professores |
| Aprovar ou recusar pedidos de acesso | Não | Alunos | Professores |

### Observações importantes sobre a matriz

- Professores e administradores são ambos considerados `isStaff()` nas regras. Isso inclui gestão dos projetos, equipamentos, reservas e membros; não existe isolamento de gestão por projeto para cada professor.
- Para equipamentos, a interface oferece atualmente o cadastro de novos itens, mas não oferece botões para editar ou excluir itens existentes. As regras do Firestore permitem essas operações a perfis de equipe; a permissão de backend não significa que exista uma ação correspondente na interface.
- O fluxo da interface faz professor criado como líder do próprio projeto. Administradores escolhem um professor aprovado como líder. As regras impedem um professor de definir outro professor como líder.
- Qualquer professor aprovado pode aprovar ou recusar uma reserva pendente, mesmo que outro professor apareça como destinatário da reserva.
- Alunos, professores e administradores aprovados podem solicitar retiradas para si. O app não tem um fluxo de empréstimo em nome de outra pessoa.
- Alunos podem ler metadados dos projetos e dos membros aprovados, mas documentos e trabalhos vinculados ao projeto só são lidos após aprovação como membro.
- A exclusão de um projeto feita pelo app apaga documentos e vínculos armazenados nas subcoleções do Firestore. Links para serviços externos são apenas referências e não apagam os arquivos hospedados fora do Firebase.
- O diretório não mostra e-mail na tabela principal, mas o e-mail consta em `public_profiles` e pode ser selecionado na exportação PDF. As regras permitem que qualquer usuário aprovado leia esses perfis públicos; portanto o e-mail não é privado entre usuários aprovados.

## 4. Como usar as áreas do sistema

### Visão geral e equipamentos

- A lista de equipamentos e as quantidades estão disponíveis a todos os usuários aprovados.
- Use a busca para localizar equipamento pelo nome, código ou categoria.
- Professores e administradores podem cadastrar equipamentos com nome, código, categoria, localização e quantidade total.
- O código é normalizado para formar o ID do documento e deve ser único.
- Uma retirada registra usuário, quantidade, data e previsão de devolução; a quantidade disponível é reduzida numa transação do Firestore.
- Uma devolução atualiza o registro da retirada e restaura a quantidade disponível.
- Professores/administradores podem devolver retiradas de outros usuários. Alunos só podem devolver as próprias.
- Registros de retirada não podem ser apagados pelo app nem diretamente pelas regras normais.

### Histórico e relatórios

- Alunos consultam seu próprio histórico; professores e administradores consultam o histórico global.
- Os relatórios refletem os dados que o perfil pode consultar. Um aluno não recebe dados globais de empréstimos ou reservas.
- As opções de exportação disponíveis na tela de relatórios geram arquivos no navegador.

### Reserva da impressora 3D

1. O usuário aprovado solicita um horário e escolhe um professor aprovado.
2. Na reserva, informa o tipo, cor e marca do filamento e o consumo estimado em gramas, ou indica que a bobina será totalmente consumida. Também pode registrar que não usará filamento ou que o material já está esgotado.
3. A reserva começa como `pending`; o pedido não altera imediatamente o saldo.
4. Professores e administradores podem aprovar ou recusar solicitações pendentes. Ao aprovar, o sistema desconta o consumo estimado ou zera o saldo restante da bobina, em uma transação atômica. Se o saldo tiver ficado insuficiente por outra aprovação, o sistema bloqueia a aprovação e informa que é preciso atualizar o consumo ou o estoque.
5. Recusar uma reserva não altera o estoque. O solicitante consulta suas reservas; os perfis de gestão consultam todas.

As regras validam a faixa de horário e o professor escolhido, mas o sistema não executa uma verificação de conflito entre reservas e não envia notificações automáticas por e-mail. A reserva é um pedido de horário, não um bloqueio automático de agenda.

O estoque é mantido por bobina/lote, cada registro com tipo, cor, marca e saldo em gramas. Alunos só consultam os saldos; professores e administradores podem cadastrar uma bobina, ajustar seu saldo e marcá-la como esgotada definindo o saldo como zero. Os valores de consumo são estimativas informadas na solicitação, não uma leitura automática da impressora.

Os registros ficam em `filament_stock/{ID}`. Reservas novas guardam em `printer_reservations/{ID}` um retrato do material escolhido, os gramas estimados, se a bobina será esgotada e se a pessoa informou que o filamento já acabou. Reservas antigas, sem campos de filamento, continuam podendo ser aprovadas sem desconto de estoque.

### Projetos

- Todos os usuários aprovados podem explorar a lista de projetos e suas descrições.
- Alunos podem solicitar filiação a quantos projetos quiserem. O pedido fica pendente até análise de um professor ou administrador.
- Alunos aprovados como membros têm acesso aos documentos e links daquele projeto.
- Professores e administradores podem criar/editar projetos, adicionar alunos já aprovados, revisar pedidos, remover membros e excluir projetos.
- Um aluno removido perde acesso aos documentos daquele projeto e pode solicitar filiação de novo.
- A área de gestão de projetos e as regras atuais não restringem um professor apenas aos projetos que lidera.
- Documentos são links HTTPS com título e descrição. As permissões do serviço externo (por exemplo, Drive) precisam ser configuradas separadamente.

### Usuários e PDF

- A lista contém perfis aprovados; é possível filtrar por nome, matrícula, e-mail ou projeto e filtrar por perfil.
- A exportação PDF usa os resultados filtrados e permite escolher nome, e-mail, matrícula e projetos filiados.
- Projetos liderados por um professor aparecem como “(líder)” no diretório.
- Para abrir o PDF, o navegador precisa permitir pop-ups para o site.

### Configurações

- O usuário altera a própria senha e escolhe tema, cor de destaque e densidade.
- As preferências de interface são guardadas no `localStorage` do navegador, associadas ao UID. Elas não sincronizam automaticamente entre dispositivos.


## 5. Segurança, configuração e publicação

### Configuração local

1. Crie o app Web no Firebase Console.
2. Habilite E-mail/senha em Authentication e crie o banco Firestore em modo de produção.
3. Copie os seis campos da configuração Web para `.env.local`, seguindo [`.env.example`](./.env.example).
4. Execute `npm install` e `npm run dev`.

Não envie `.env`/`.env.local`, senhas ou service account para o repositório. A configuração Firebase do cliente, incluindo API key Web, identifica o projeto, mas não substitui as regras de segurança.

### GitHub Pages

Configure estes repository secrets em **Settings → Secrets and variables → Actions**:

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`

O `APP_ID` é o App ID do app Web Firebase (normalmente semelhante a `1:...:web:...`), não o Measurement ID do Google Analytics (que começa com `G-`). O workflow valida se todos os valores existem e publica em GitHub Pages após um push para `main`/`master` ou execução manual.

Para publicar regras e índices Firestore, use:

```sh
firebase deploy --only firestore:rules,firestore:indexes
```

Publicar o frontend e publicar regras Firestore são operações distintas. Um deploy de Pages não atualiza as regras.

### Primeiro administrador

Não há cadastro público de administrador. O primeiro perfil administrativo deve ser criado manualmente e com cuidado no Firebase Console, na mesma instância/projeto configurada no app. O procedimento detalhado e os campos de `profiles/{UID}`, `matriculas/{matrícula}` e `public_profiles/{UID}` estão em [`FIREBASE_SETUP.md`](./FIREBASE_SETUP.md).

## 7. Diagnóstico de problemas

### “Configure o Firebase. Veja FIREBASE_SETUP.md.”

- Confirme que os seis secrets estão configurados no repositório GitHub e têm os nomes exatos.
- Confirme que `VITE_FIREBASE_APP_ID` é o App ID do app Web, não `G-...` do Analytics.
- Rode novamente o workflow do GitHub Pages e aguarde o resultado final.
- Recarregue o site sem cache (`Ctrl+F5`).
- O `.env` local não corrige o build remoto do GitHub Actions.

### E-mail de confirmação enviado, mas a conta não acessa o app

- Verifique Authentication para saber se a conta existe.
- O pedido de acesso fica em `access_requests/{UID}`; o perfil só é criado depois da confirmação e aprovação.
- Confirme o e-mail e use **Já confirmei meu e-mail · Atualizar**.
- Aguarde a análise do professor (aluno) ou administrador (professor).
- Em caso de “Missing or insufficient permissions”, verifique se as regras foram publicadas no projeto Firebase correto e se o documento de matrícula/solicitação está consistente.

### Erros em projetos, reservas ou diretório

- Confira se o usuário está aprovado e tem o papel esperado em `profiles/{UID}`.
- Confira se as regras Firestore publicadas correspondem a [`firestore.rules`](./firestore.rules).
- Confira índices compostos sugeridos pelo Firestore para consultas que os solicitem; índices simples não devem ser adicionados como índice composto desnecessário.
- Não compartilhe senhas, tokens, service account ou os valores completos do `.env` ao pedir ajuda.

## 8. Limitações conhecidas

- O plano Firebase Spark tem cotas e condições que podem mudar; não há garantia de serviço gratuito indefinidamente.
- Firebase Spark não oferece Cloud Functions. O sistema não envia e-mails próprios de aviso para aprovação de acesso ou reservas; mensagens de confirmação e redefinição são do Firebase Authentication.
- Os links dos documentos são externos. O Firestore limita quem lê o link dentro do app, mas não controla permissões do arquivo hospedado fora do Firebase.
- Preferências visuais ficam apenas no navegador atual.
- Projetos são removidos em cascata pelo cliente, apagando lotes das subcoleções antes do documento principal. Falhas durante o processo podem exigir nova tentativa por um professor/administrador.
- Contas e senhas do antigo Supabase não são migradas automaticamente.

## 9. Manutenção do guia

Ao alterar papéis, telas de gestão, regras ou coleções:

1. Atualize primeiro as regras e valide as permissões no ambiente Firebase/emulador.
2. Atualize esta matriz e as descrições das coleções para refletir o comportamento real.
3. Atualize [`FIREBASE_SETUP.md`](./FIREBASE_SETUP.md) se o procedimento de configuração ou publicação mudar.
4. Rode `npm run lint` e `npm run build`.
5. Publique separadamente o frontend e as regras Firestore quando ambos tiverem mudado.
