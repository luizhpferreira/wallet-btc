# Charge Bitcoin

Uma carteira Bitcoin não-custodial para dispositivos móveis, desenvolvida com React Native e Expo.

## Funcionalidades

- ✅ Criação de carteira Bitcoin não-custodial
- ✅ Restauração de carteira via mnemônico
- ✅ Múltiplas carteiras
- ✅ Envio e recebimento de Bitcoin
- ✅ Escaneamento de QR codes
- ✅ Backup e restauração de carteiras
- ✅ Suporte a diferentes tipos de endereços (Legacy, P2SH, Bech32)
- ✅ Estimativa de taxas de rede
- ✅ Histórico de transações

## Tecnologias

- React Native
- Expo
- TypeScript
- BitcoinJS
- @noble/secp256k1
- @scure/bip39
- @scure/bip32

## Instalação

```bash
npm install
```

## Execução

```bash
# Desenvolvimento
npm start

# iOS
npm run ios

# Android
npm run android
```

## Estrutura do Projeto

```
src/
├── components/          # Componentes UI reutilizáveis
├── screens/            # Telas da aplicação
├── services/           # Serviços (Bitcoin, API)
├── navigation/         # Configuração de navegação
├── theme/             # Tema e estilos
├── hooks/             # Hooks customizados
├── utils/             # Utilitários
└── setup/             # Configurações iniciais
```

## Segurança

- Carteiras são armazenadas localmente no dispositivo
- Chaves privadas nunca saem do dispositivo
- Suporte a backup via mnemônico BIP39
- Validação rigorosa de endereços Bitcoin

## Licença

Proprietário - Luma
