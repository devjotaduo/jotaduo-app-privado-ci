# jotaduo-app-privado-ci

Executa os testes do repositório privado `jotaduo2-eng/jotaduo-app-privado` em runners hospedados pelo GitHub, gratuitos em repositório público. Criado em 15/11/2026, quando o runner próprio do `servidor-desativado` ficou fora.

O workflow `Vigia` olha a origem num schedule de 10 minutos (`*/10`) com a chave de leitura (`git ls-remote`) e dispara o `Tests` para cada commit novo da `main` ou de pull request. O GitHub não garante a hora exata do schedule: medido nas 29 execuções do Vigia de 03/12/2026, o intervalo real entre elas foi de 10 a 23 minutos, com média de 15,9. O commit só entra em `vistos.txt` (branch `estado`) quando o dispatch deu certo, e o veredito de cada commit sai dos próprios runs do `Tests` neste repositório: um commit que reprovou é repetido depois de um cooldown de 6 horas, no máximo 3 tentativas, e o que ainda não ficou verde fica em `pendentes.txt`. A cada volta a `main` tem cota 2 e os pull requests cota 8, e os pull requests novos são servidos antes dos antigos. É o caminho que funciona hoje, porque a conta não tem minutos de runner hospedado nos repositórios privados. O `Tests` **também tem** um disparo por push em `run/pr-<número>-<commit>-<execução>-<tentativa>` (testa o merge do pull request) ou `run/sha-<commit>-<execução>-<tentativa>` (um commit da `main`), feito por um workflow na origem com uma chave de deploy de escrita neste repositório — **caminho desligado hoje**: o workflow `ci-hospedado.yml` da origem não existe (o `GET` do path dá 404 e o histórico do path é vazio) e o secret `CI_TRIGGER_KEY` não existe em nenhum dos dois repositórios. Para ligá-lo de novo é preciso criar a chave de deploy de escrita neste repositório e guardar a metade privada como secret na origem — é a decisão que está em aberto na issue #450 do repositório `jotaduo2-eng/kit-agentes-universal`. Também roda à mão:

```bash
gh workflow run tests.yaml --repo devjotaduo/jotaduo-app-privado-ci -f ref=<branch>
```

O código é lido com uma chave só de leitura guardada no secret `SOURCE_DEPLOY_KEY`. Os logs das execuções são públicos: uma falha de typecheck, lint ou teste imprime trechos do código da origem.

Os pacotes `@devjotaduo` vêm do registro `npm.jotaduo.com` com o token de leitura no secret `NPM_JOTADUO_TOKEN` deste repositório. O GitHub mascara o valor nos logs, mas qualquer pessoa com escrita aqui consegue lê-lo: o token nunca pode ter mais que leitura.

A decisão do que o `Vigia` dispara está em `.github/scripts/vigia-veredito.mjs`, e o teste em `.github/scripts/vigia-veredito.test.mjs` roda com `node --test .github/scripts/`.

## O check run `ci-publico`

O resultado volta para a origem como o check run `ci-publico`, publicado pelo App `5912992` (`jotaduo-fork-bot`), e é esse check que a proteção da `main` do repositório privado exige. O `start` publica o check pendente no commit exato da origem e o `report` o conclui; a chave do App fica no environment `ci` (secret `CI_APP_PRIVATE_KEY`) e só existe nesses dois jobs, que não executam o código baixado. O job `test` não referencia segredo do App.

O check é publicado no commit do pull request, não no commit de merge: é assim que o GitHub liga o check ao pull request e o merge automático espera por ele.

A suíte roda typecheck, lint, os testes do app (`yarn check`) e os testes do editor (`render/`), os mesmos que o CI próprio da origem rodava.
