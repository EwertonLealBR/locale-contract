# locale-contract

[English](README.md)

Uma tradução feita por IA pode manter todas as chaves do JSON e quebrar a tela. O locale-contract compara os espaços reservados para dados dinâmicos e aponta onde a tradução mudou o formato, perdeu uma ocorrência ou desativou o escape de um valor.

| Original | Tradução | Resultado |
| --- | --- | --- |
| `Ship to {city}` | `Enviar para {{city}}` | `syntax-changed` |
| `Hello {{name}}` | `Olá {{- name}}` | `escaping-changed` |
| `Use %1$s for %2$d%% off` | `Ganhe %2$d%% de desconto com %1$s` | Passou |
| `%s sent %d items` | `%d itens enviados por %s` | Duas ocorrências de `format-changed` |

## Teste local

Abra a pasta do repositório com Node.js 20 ou superior. A execução dispensa instalação de pacotes, conexão com a internet e chave de API.

```sh
node bin/locale-contract.js examples/en.json examples/pt-BR.json
# 7 string pairs checked, 0 findings
```

O segundo exemplo contém erros propositais e termina com código 1. Execute separadamente.

```sh
node bin/locale-contract.js --redact examples/en.json examples/pt-BR.broken.json
```

```text
syntax-changed 1
format-changed 2
placeholder-missing 2
placeholder-added 1
escaping-changed 1
7 string pairs checked, 7 findings
```

Retire `--redact` para localizar cada problema. Uma das linhas do relatório fica assim.

```text
syntax-changed "/checkout/delivery" {"slot":"city","sourceOffset":8,"targetOffset":23,"from":"brace","to":"i18next"}
```

Nesse caso, restaure `{city}` e mantenha a ordem natural da frase em português. Depois, rode a verificação novamente. A ferramenta só lê os arquivos locais.

## Detectar uma variável que saiu do singular e foi parar no plural

Em `{n} file|{n} files` e `arquivo|{n} + {n} arquivos`, a variável aparece duas vezes em cada mensagem. Mesmo assim, o singular perdeu o número. Use `--pipe-forms` quando o aplicativo separa as formas a cada `|` e os dois idiomas exigem as mesmas formas na mesma ordem.

```sh
node bin/locale-contract.js --pipe-forms en.json pt.json
node bin/locale-contract.js --pipe-forms --preflight en.json
```

Use `{ pipeForms: true }` nas duas funções de verificação em JavaScript ou `pipe-forms: 'true'` em `with` na Action a partir da v0.4.0. Por padrão, a barra vertical é texto comum. Se a quantidade de formas mudar, o código será `form-count-changed`. Cada forma reinicia os argumentos de printf. A mensagem conta uma vez no relatório. As formas começam em 1 e as posições consideram o texto inteiro. Formas vazias ou mais de 128 formas são inválidas.

Deixe a opção desligada se os idiomas usarem categorias de plural diferentes, barras verticais literais ou escapadas, ou expressões com barras verticais. A ferramenta não avalia regras de plural nem identifica frases mantidas em inglês.

## Testar a compatibilidade antes de bloquear alterações

```sh
node bin/locale-contract.js --preflight --json --redact examples/en.json
# {"checked":7,"total":0,"counts":{}}
```

Rode uma vez por arquivo. A função `preflightCatalog(catalogo)` analisa cada texto uma vez e emite no máximo um alerta por caminho. `invalid-source` significa que o leitor não interpretou o trecho, como em um plural aninhado de ICU. Confira a sintaxe antes de atribuir o problema à tradução. `no-strings` indica ausência de textos. Ambos retornam 1. Erros de arquivo ou de opções retornam 2. Use `--no-printf` quando a aplicação não usar printf. As opções de comparação `--allow-extra` e `--allow-numbered` são recusadas nesse modo.

Até `pt-BR.broken.json` passa sozinho. Para encontrar as sete diferenças de tradução, compare os dois arquivos.

## Verificar um pull request no GitHub Actions

Salve este conteúdo em `.github/workflows/locales.yml` e ajuste os caminhos. A ação funciona sem instalar a CLI. Ela mostra só contagens e fornece as saídas `checked` e `findings`. Mantenha a permissão de leitura e não envie segredos.

```yaml
name: Translation check
on: [pull_request]
permissions:
  contents: read
jobs:
  locales:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          persist-credentials: false
      - uses: EwertonLealBR/locale-contract@01f951fc8b2df97b6c0a45eeb1d8e890863cc443
        with:
          source: locales/en.json
          target: locales/pt-BR.json
```

Use arquivos comuns dentro do projeto. Caminhos absolutos, segmentos de pasta superior e links simbólicos são recusados. A ação falha se encontrar divergências, entrada inválida ou nenhum par de textos para comparar. As opções `allow-extra`, `allow-numbered`, `no-printf` e `pipe-forms` aceitam `'true'` e `'false'`. Para consultar as chaves, use a CLI localmente.

### Conferir com o i18next

O [exemplo opcional](examples/i18next.mjs) compara o diagnóstico com o texto que o i18next exibe. Numa cópia limpa do projeto com Node 22 ou superior, rode

```sh
npm install --ignore-scripts --no-save --no-package-lock i18next@27.2.15
node examples/i18next.mjs
```

As três linhas mostram o exemplo correto e os problemas `escaping-changed` e `syntax-changed`. A ação e a CLI funcionam sem instalar o i18next.

## Como usar em integração contínua

```text
locale-contract [--json] [--redact] [--allow-extra] [--allow-numbered] [--no-printf] [--pipe-forms] ORIGINAL.json TRADUCAO.json
```

No repositório, use `node bin/locale-contract.js` para chamar o programa. Antes de caminhos que começam com hífen, passe `--`.

| Código de saída | Significado | O que conferir |
| --- | --- | --- |
| 0 | Nenhuma divergência nas verificações executadas | Veja se `checked` corresponde ao número esperado de pares de texto |
| 1 | Divergência ou sintaxe de mensagem fora do escopo | Revise os textos indicados e rode novamente |
| 2 | Argumentos inválidos ou arquivo ilegível, grande demais ou malformado | Confira a mensagem em stderr |

Com `--json`, a saída padrão contém `checked`, `total`, `counts` e `issues`. Os caminhos seguem [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901). Os índices de texto começam em zero e usam unidades UTF-16 da mensagem decodificada. O relatório omite as frases completas e as opções de formatação, mas os nomes de chaves e variáveis podem conter dados privados. Em registros compartilhados, habilite `--redact` para exibir só as contagens.

```sh
node bin/locale-contract.js --json --redact examples/en.json examples/pt-BR.json
# {"checked":7,"total":0,"counts":{}}
```

## API em JavaScript

```js
import { compareLocales, parseCatalog } from './src/index.js';

const original = parseCatalog('{"notice":"%s has %d files"}');
const traducao = { notice: '%2$d arquivos de %1$s' };
const relatorio = compareLocales(original, traducao, { allowNumbered: true });
console.log(relatorio); // { checked: 1, issues: [] }
```

`parseCatalog(texto)` rejeita JSON inválido, chaves duplicadas e arquivos sem objeto na raiz. Use essa função antes que um leitor JSON comum descarte as chaves repetidas. `compareLocales` recebe objetos JSON já lidos, preserva as entradas e devolve uma lista de divergências.

| Opção de terminal | Opção de API | Quando usar |
| --- | --- | --- |
| `--allow-extra` | `allowExtra` | Aceitar chaves adicionais em objetos, preservando o tamanho dos arrays. |
| `--allow-numbered` | `allowNumbered` | Permitir alternância entre printf sequencial e numerado se posições e formatos coincidirem. Confira se o aplicativo aceita os dois formatos. |
| `--no-printf` | `noPrintf` | Ignorar printf e `%%` em textos com URLs ou porcentagens literais. `%{nome}` continua sendo verificado. |
| `--pipe-forms` | `pipeForms` | Comparar as formas correspondentes quando toda barra vertical for separador. |

## O que a ferramenta confere

* Objetos aninhados, arrays por índice, traduções vazias, tipos e alterações de metadados escalares. Uma seção ausente gera um único aviso. `checked` conta os pares de texto encontrados nos dois lados.
* Quantidade de ocorrências de `{nome}`, `${nome}`, `%{nome}` e `{{nome}}`, inclusive nomes numéricos, com pontos ou com caracteres Unicode. A comparação prioriza ocorrências idênticas, depois a mesma sintaxe e, por fim, o mesmo nome em sintaxes diferentes.
* [Interpolação do i18next](https://www.i18next.com/translation-function/interpolation) com delimitadores padrão, desativação de escape em `{{- nome}}` e [formatação](https://www.i18next.com/translation-function/formatting). O trecho após a vírgula é comparado literalmente, ignorando apenas os espaços externos.
* Parte da sintaxe [printf](https://man7.org/linux/man-pages/man3/printf.3.html), incluindo `%s`, `%02d`, `%.2f`, `%1$s`, `%(nome)s` e `%%`. Índices numéricos começam em 1 e seguem sem lacunas. Argumentos nomeados e numerados podem mudar de ordem. Os sequenciais consomem argumentos na ordem em que aparecem. A troca entre dois `%s` idênticos é indetectável.

## Limites

Use objetos JSON em UTF-8 com até 128 níveis de objetos e arrays. O terminal aceita até 8 MiB por arquivo. O processamento ocorre em memória e segue a precisão numérica do JavaScript. Dois catálogos vazios podem passar com zero pares verificados.

Chaves literais no texto, plurais ICU aninhados e delimitadores personalizados ficam fora da gramática. Chaves malformadas, modos de endereçamento printf misturados e largura ou precisão dinâmica podem gerar `invalid-source` ou `invalid-target`. Uma falha de sintaxe interrompe a comparação de variáveis daquele par. Sequências desconhecidas com porcentagem podem passar como texto ou parecer variáveis. Teste separadamente a qualidade linguística, as regras de plural e a compatibilidade com o aplicativo.

## Origem dos casos

[Kestra #17790](https://github.com/kestra-io/kestra/issues/17790) relatou uma tradução gerada que transformou chaves simples em duplas. [Open Notebook #1159](https://github.com/lfnovo/open-notebook/issues/1159) descreveu a troca inversa. [Superset #44551](https://github.com/apache/superset/issues/44551) documentou falhas de printf, inclusive em português do Brasil. Os exemplos aqui são sintéticos. Os arquivos gettext do Superset precisariam ser convertidos para JSON.

Para outros formatos e regras de plural, consulte [i18n-validate](https://github.com/i18n-agent/i18n-validate). Aqui o foco é comparar diferentes sintaxes no mesmo JSON e permitir uso direto em testes Node.

Rode `node --test` para verificar os exemplos e as regressões. O [guia de contribuição](CONTRIBUTING.md) inclui propostas para ampliar a cobertura.
