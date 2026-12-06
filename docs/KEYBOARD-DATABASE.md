# Macrit — Keyboard Database

## 1. Objetivo

Definir um formato interno versionado para armazenar informações de teclados USB, interfaces HID, padrões físicos, geometrias e layouts lógicos. O banco deve funcionar offline, ser modular e aceitar importação de fontes externas com proveniência.

Não existe garantia de um catálogo que contenha todos os teclados existentes. O sistema deve representar desconhecidos sem inventar atributos.

## 1.1 Configuração visual já implementada

A tela de teclado permite escolher, por perfil, o tamanho visual (`100`, `80`, `60`) e o layout lógico (`abnt2`, `usQwerty`, `latinAmericanQwerty`). Essas preferências ficam em `Profile.keyboard_size` e `Profile.keyboard_layout` (`AppData.version = 2`) e alteram apenas a geometria/legendas exibidas. Os bindings continuam usando os IDs atuais de tecla/botão.

A representação completa das teclas físicas extras do ABNT2 e a separação entre geometria detectada e layout lógico continuam sendo evolução futura deste banco.

## 2. Princípios

1. Separar dispositivo, interface, geometria, padrão físico, layout lógico e mapeamento do sistema.
2. Não usar caracteres exibidos como identidade de tecla.
3. Não usar Virtual-Key do Windows como identificador universal.
4. Preservar origem, versão, licença e transformação dos dados importados.
5. Permitir campos desconhecidos (`null` ou ausentes).
6. Permitir extensão sem quebrar consumidores antigos.
7. Não executar macros ou ações de sistema a partir de dados importados.

## 3. Estrutura proposta

```text
keyboard-database/
  index.json
  schema/
    device.schema.json
    interface.schema.json
    physical-layout.schema.json
    logical-layout.schema.json
    geometry.schema.json
    recognition.schema.json
  standards/
    ansi.json
    iso.json
    jis.json
    regional.json
  layouts/
    pt-BR/
    en-US/
    en-GB/
    de-DE/
    fr-FR/
    ja-JP/
  geometries/
    full-size.json
    tkl.json
    75-percent.json
    65-percent.json
    60-percent.json
    compact.json
  hid/
    usage-pages.json
    keyboard-usages.json
    consumer-usages.json
  manufacturers/
  devices/
  mappings/
    windows.json
    linux.json
    macos.json
  metadata/
    sources.json
    database-version.json
```

## 4. Categorias de dados

| Categoria | Exemplo | O que descreve |
|---|---|---|
| Device | VID/PID e revisão | Identidade do produto USB |
| Interface | Usage Page/Usage | Função exposta pela interface |
| HID usage | Keyboard/Keypad usage | Função HID de uma tecla |
| Physical standard | ANSI, ISO, JIS | Família física/arranjo |
| Geometry | Full-size, TKL, 75% | Formato e posições |
| Logical layout | pt-BR ABNT2, en-US | Caracteres, camadas e regras |
| Platform mapping | Windows, Linux, macOS | Conversões específicas da plataforma |

ANSI/ISO/JIS são padrões/arranjos físicos. ABNT2 deve ser modelado como layout lógico/configuração regional compatível com determinada geometria; não tratar ABNT2 como sinônimo de ISO.

## 5. Exemplo de registro de layout lógico

```json
{
  "schema_version": "1.0.0",
  "id": "pt-BR.abnt2",
  "name": "Português (Brasil) — ABNT2",
  "category": "logical_layout",
  "locale": "pt-BR",
  "language": "Portuguese",
  "region": "BR",
  "physical_compatibility": ["iso"],
  "layers": {
    "base": {},
    "shift": {},
    "altgr": {},
    "shift_altgr": {}
  },
  "dead_keys": [],
  "source_refs": [],
  "provenance": {
    "source": "to_be_verified",
    "source_version": null,
    "license": null,
    "imported_at": null
  }
}
```

O exemplo é apenas um esqueleto de schema. Não deve ser publicado como layout completo enquanto os mapas de teclas e as fontes não forem verificados.

## 6. Exemplo de tecla

```json
{
  "id": "key-enter",
  "hid": {
    "usage_page": "0x07",
    "usage_id": "0x28"
  },
  "position": {
    "row": 3,
    "column": 14,
    "width_units": 2,
    "height_units": 1
  },
  "logical": {
    "base": "\n",
    "shift": null,
    "altgr": null,
    "shift_altgr": null
  },
  "flags": {
    "modifier": false,
    "dead_key": false,
    "special": true
  }
}
```

O HID Usage identifica a função/tecla reportada na interface HID. O caractere final depende do layout lógico e do processamento do sistema operacional.

## 7. Exemplo de fingerprint de dispositivo

```json
{
  "schema_version": "1.0.0",
  "vendor_id": "0000",
  "product_id": "0000",
  "revision": null,
  "interface_number": 0,
  "usage_page": "0x01",
  "usage": "0x06",
  "report_descriptor_hash": null,
  "manufacturer": null,
  "product_name": null,
  "serial_number": null
}
```

Não usar VID/PID isoladamente como identidade infalível. Dispositivos compostos podem expor múltiplas interfaces e variantes de firmware.

## 8. Reconhecimento

O resultado deve incluir:
- `status`: `detected`, `needs_confirmation` ou `unknown`;
- candidatos possíveis;
- evidências que justificam cada candidato;
- fonte de cada evidência;
- confiança calibrada e documentada, quando houver base para isso;
- escolhas manuais persistidas separadamente.

Evidências possíveis:
- propriedades USB;
- interface e protocolo HID;
- report descriptor;
- atributo de padrão físico quando disponível;
- base local de dispositivos;
- informações do sistema operacional;
- confirmação explícita do usuário.

## 9. Fontes e licenças

Fontes candidatas a avaliar:
- USB-IF HID Specifications / HID Usage Tables;
- Unicode CLDR Keyboard Data;
- XKB / xkeyboard-config;
- documentação pública de fabricantes.

Antes de importar:
1. conferir versão e formato;
2. verificar licença e atribuição;
3. registrar URL/fonte e data;
4. registrar transformação aplicada;
5. criar fixtures e testes;
6. não presumir que a fonte seja completa.

## 10. Versionamento

Separar:
- versão do schema;
- versão do conteúdo da base;
- versão de cada fonte importada.

Mudanças incompatíveis no schema exigem migração ou suporte a versões anteriores. Uma atualização de layout não deve modificar `macrit.json` automaticamente.
