# Agenda Psi

Protótipo interativo de gestão para profissionais de secretariado remoto, com múltiplos clientes e uma agenda independente por profissional.

## Como executar

Abra `index.html` diretamente no navegador, ou sirva o diretório com:

```sh
python -m http.server 8000
```

Acesse http://localhost:8000. Não há dependências nem configuração de credenciais para esta demonstração.

## Navegação

O gestor tem apenas Visão geral e Clientes. Ao abrir um profissional, são exibidas as guias Dashboard, Pacientes, Agenda, Financeiro e WhatsApp. Os controles demonstrativos de confirmação automática ficam dentro de WhatsApp, sem guia própria.

## Recursos

- Dashboard consolidado, com indicadores por profissional, gráfico de volume e confirmações.
- Cadastro de profissionais e pacientes fictícios; disponibilidade configurável por dia, horário e duração.
- Calendário individual por cliente, com pontos verdes (confirmado), amarelos (aguardando) e vermelhos (alteração solicitada ou sem confirmação).
- Simulador de mensagem de confirmação, com respostas Confirmar e Alterar.
- Oferta de até três horários livres nos próximos 14 dias, sem sobrepor sessões do mesmo profissional. A reserva antiga só é liberada quando o novo horário é escolhido e revalidado.
- Ao reagendar, a sessão retorna a aguardando confirmação e o indicador de lembrete é reiniciado. A ação “Simular próximas 24h” registra os lembretes de sessões pendentes nessa janela sem duplicá-los.
- Financeiro, cobrança e fatura demonstrativas, pagamento manual e histórico de lembretes.
- Tela de conexão individual com WA-AKG, simulada na interface.

## Roteiro de demonstração

1. Entre em Clientes e abra Dra. Helena Martins.
2. Selecione uma sessão no calendário e clique em Simular mensagem.
3. Clique em Alterar, selecione um horário disponível e confira a nova data na agenda.
4. Simule a confirmação no novo horário, ou use WhatsApp para visualizar o ciclo de lembretes.
5. Confira Financeiro e a tela WhatsApp.

## Railway e API

Projeto independente Agenda Psi, no mesmo workspace Railway da Guinda Silva. O Dockerfile inicia `node server.mjs` em `PORT` (8080 por padrão). A API possui `GET /health`, `GET /api/status` e adaptador opcional para consultar sessão, iniciar sessão e solicitar QR de WA-AKG com prefixo exclusivo `agenda-ai-`.

O adaptador fica bloqueado até configurar `WAKG_BASE_URL`, `WAKG_API_KEY` e `ADMIN_PASSWORD` nas variáveis privadas do serviço. A senha habilita autenticação HTTP Basic no servidor (usuário admin). Não há credenciais no repositório; a interface continua simulada e não consome ainda as rotas WA-AKG. O projeto Railway foi criado, mas o deploy foi recusado por limite de provisionamento do plano gratuito; não existe serviço publicado.

## Limites e preparação para produção

Este repositório é público. Use exclusivamente informações fictícias. Os dados persistem no navegador (localStorage); não há autenticação multiusuário, banco central, segregação de acesso entre contas, worker em segundo plano, emissão fiscal, QR real ou envio real. O relógio da demonstração usa a hora local do navegador. O botão de simulação deve ser acionado manualmente.

O layout foi adaptado a partir dos padrões de cards, calendário e dashboard de GuindaSilva/Guindasilva. A integração de referência é o módulo `apps/api/integrations/wakg.mjs` daquele projeto (WA-AKG REST v1.6.1+).

Para a próxima fase: autenticação e autorização por workspace/profissional, banco transacional com restrição de sobreposição, timezone America/Sao_Paulo, worker com fila de lembretes a T-24h (envio idempotente e retentativas), instância WA-AKG exclusiva por profissional e credenciais somente no servidor, QR obtido do servidor, webhook autenticado com respostas correlacionadas a sessão/versão/paciente, revalidação transacional de horários e trilha de auditoria. Antes de usar dados reais, revisar privacidade, consentimento/base legal, minimização, controle de acesso e retenção conforme LGPD. Não armazenar prontuários ou conteúdo clínico neste protótipo.

## Verificações

A lógica JavaScript foi exercitada com DOM simulado: renderização do dashboard e da agenda, sobreposição, botões de confirmação/alteração, busca de horários, reagendamento e reinício do lembrete, confirmação, janela de 24h, deduplicação de lembretes, financeiro e indicação de QR indisponível. Oito verificações adicionais de navegação e escopo dos dados passaram com DOM simulado. A renderização visual em navegador e integração real não foram verificadas.


## Operação e segurança (produção)
- Endereço principal: https://agendaai-iota.vercel.app. A Vercel encaminha as rotas ao servidor Railway; o PostgreSQL e os workers ficam na Railway.
- No ícone de segurança da conta, altere a senha inicial para uma senha exclusiva (mínimo de 16 caracteres). Ative TOTP no autenticador e guarde os oito códigos de recuperação fora do sistema. Códigos de uso único redefinem a senha e desativam TOTP; reative-o em seguida. A senha inicial de infraestrutura não deve ser apagada nem rotacionada diretamente até que a chave de criptografia legada e a assinatura de sessões sejam migradas.
- A guia Operação exibe saúde das rotinas, último backup verificado, gateway, capacidade e envios não confirmados. A execução de um worker não garante entrega de uma mensagem. Não reenviar automaticamente uma operação cujo resultado é incerto.
- Backups: um snapshot lógico diário, consistente por transação, compactado e criptografado com AES-256-GCM, no bucket privado `agenda-backups`, com leitura de volta e validação. Retenção de 30 dias. A chave `BACKUP_ENCRYPTION_KEY` é uma variável privada do serviço: guarde uma cópia em cofre de segredos separado. A restauração completa deve ser ensaiada em um banco isolado antes de uso real; importar tabelas exige aplicar o esquema e respeitar as dependências. Não restaurar diretamente sobre produção sem aprovação.
- Privacidade: solicitações de acesso, correção e exclusão por profissional; exportação local dos dados vinculados ao paciente, suspensão de contatos/recorrência e exclusão apenas de cadastros sem histórico. Registros sujeitos a guarda exigem revisão e política própria. O exportador não inclui conversas externas mantidas no WhatsApp; as cópias de segurança expiram pela retenção do bucket. Estes controles não constituem certificação de conformidade LGPD.
- Financeiro: regra de dia útil exclui sábados, domingos e feriados nacionais fixos. Configure feriados móveis, estaduais e municipais na lista de clientes > Configurações > Feriados. Cobranças já emitidas não mudam.
- Limite atual: 5.000 registros por coleção no documento de estado. A guia Operação sinaliza 80% de ocupação. Migração para armazenamento relacional por cliente, com índices/paginação, necessita validação de integridade e concorrência em ambiente isolado.
- Antes de usar dados reais: testar login em Vercel, conexão por QR, lembretes, escolha de modalidade, reagendamento, cobrança, comprovantes, suporte, recuperação de acesso e restauração de backup. Confirmar política de privacidade/guarda e autorização de contato. Não usar informações de pacientes para testes.

## Perfis de acesso
- Master (login admin): gerencia gestores, cria contas, ativa/desativa acessos e acompanha a operação.
- Gestor: cria as próprias workspaces de profissionais e pacientes, com isolamento de acesso por vínculo de propriedade. Não acessa a administração global.
- Psicólogo: mantém acesso à própria workspace.
- Paciente: conta individual criada no cadastro do paciente, com consulta da própria agenda. Não acessa cadastros de outros pacientes ou dados clínicos/financeiros do profissional.
- Configurações na sidebar: troca de senha com confirmação dupla e código do autenticador se TOTP estiver habilitado. A senha antiga não é pedida na troca de senha.
- Endereço: https://agendapsi-consecom.vercel.app. Os identificadores de sessões WA-AKG e domínio original do backend foram preservados.
- Sem planos ou cobrança de assinatura nesta etapa.
