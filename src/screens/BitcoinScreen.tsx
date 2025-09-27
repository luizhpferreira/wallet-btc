import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ScrollView,
  SafeAreaView,
  Modal,
  Linking,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { colors, spacing } from '../theme';
import { bitcoinService } from '../services/bitcoinService';
import { bitcoinApiService } from '../services/bitcoinApiService';
import { multiWalletService } from '../services/multiWalletService';
import { Ionicons } from '@expo/vector-icons';
import { useDeviceInfo } from '../hooks/useDeviceInfo';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system';

// import { BackupButton } from '../components/BackupButton';

interface BitcoinScreenProps {
  navigation: any;
}

export const BitcoinScreen: React.FC<BitcoinScreenProps> = ({ navigation }) => {
  const [hasWallet, setHasWallet] = useState(false);
  const [isChecking, setIsChecking] = useState(true);
  const [wallet, setWallet] = useState<any>(null);
  const [balance, setBalance] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [backendAvailable, setBackendAvailable] = useState(false);
  const [balanceUnit, setBalanceUnit] = useState<'sats' | 'BTC'>('sats');
  const [transactions, setTransactions] = useState<any[]>([]);
  const [loadingTransactions, setLoadingTransactions] = useState(false);
  const [showAllTransactions, setShowAllTransactions] = useState(false);
  const [selectedTx, setSelectedTx] = useState<any | null>(null);
  const [txDetails, setTxDetails] = useState<{ fromAddress?: string; toAddress?: string } | null>(null);
  const [loadingTxDetails, setLoadingTxDetails] = useState(false);
  const [copiedItem, setCopiedItem] = useState<string | null>(null);
  const [allWallets, setAllWallets] = useState<any[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  const [newWallet, setNewWallet] = useState<any>(null);
  const [showMnemonic, setShowMnemonic] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [loadingWallets, setLoadingWallets] = useState(false);
  const [walletLoadingStates, setWalletLoadingStates] = useState<{[key: string]: boolean}>({});
  const deviceInfo = useDeviceInfo();

  useEffect(() => {
    const initializeApp = async () => {
      try {
        console.log('🔍 [APP_INIT] Inicializando aplicação...');
        await checkWallet();
        await loadAllWallets();
        console.log('✅ [APP_INIT] Aplicação inicializada com sucesso');
      } catch (error) {
        console.error('❌ [APP_INIT] Erro ao inicializar aplicação:', error);
      }
    };
    
    initializeApp();
  }, []);

  const loadAllWallets = async () => {
    try {
      setLoadingWallets(true);
      console.log('🔍 [DEBUG] loadAllWallets - Carregando carteiras...');
      const wallets = await multiWalletService.loadWallets();
      console.log('🔍 [DEBUG] loadAllWallets - Carteiras carregadas:', wallets.length);
      
      // Inicializar com carteiras sem saldo (para mostrar imediatamente)
      const initialWallets = wallets.map(wallet => ({
        ...wallet,
        balance: 0,
        balanceSats: 0,
        isLoading: true
      }));
      setAllWallets(initialWallets);
      
      // Inicializar estados de loading para cada carteira
      const loadingStates: {[key: string]: boolean} = {};
      wallets.forEach(wallet => {
        loadingStates[wallet.id] = true;
      });
      setWalletLoadingStates(loadingStates);
      
      // Carregar saldos em paralelo com timeout
      const loadWalletBalance = async (walletItem: any, index: number) => {
        try {
          console.log(`🔍 [DEBUG] loadAllWallets - Carregando saldo para carteira ${index + 1}/${wallets.length}:`, walletItem.name);
          
          // Limpar cache para esta carteira específica
          bitcoinService.instance.clearBalanceCache();
          
          // Restaurar carteira temporariamente para obter endereços
          const tempWallet = await bitcoinService.instance.restoreWallet(walletItem.mnemonic, walletItem.id);
          if (tempWallet) {
            const walletAddress = tempWallet.addresses.bech32 || tempWallet.addresses.p2pkh || tempWallet.addresses.p2sh;
            if (walletAddress) {
              const balanceData = await bitcoinService.instance.getAddressBalance(walletAddress);
              const balanceInBTC = balanceData.balance / 100000000;
              console.log(`💰 [DEBUG] loadAllWallets - Saldo carregado para ${walletItem.name}:`, balanceInBTC, 'BTC');
              
              // Atualizar carteira específica
              setAllWallets(prev => prev.map(w => 
                w.id === walletItem.id 
                  ? { ...w, balance: balanceInBTC, balanceSats: balanceData.balance, isLoading: false }
                  : w
              ));
              
              // Remover loading state
              setWalletLoadingStates(prev => {
                const newState = { ...prev };
                delete newState[walletItem.id];
                return newState;
              });
              
              return {
                ...walletItem,
                balance: balanceInBTC,
                balanceSats: balanceData.balance,
                isLoading: false
              };
            }
          }
          
          // Se não conseguiu carregar, definir como 0
          setAllWallets(prev => prev.map(w => 
            w.id === walletItem.id 
              ? { ...w, balance: 0, balanceSats: 0, isLoading: false }
              : w
          ));
          
          setWalletLoadingStates(prev => {
            const newState = { ...prev };
            delete newState[walletItem.id];
            return newState;
          });
          
          return {
            ...walletItem,
            balance: 0,
            balanceSats: 0,
            isLoading: false
          };
        } catch (error) {
          console.error(`❌ [DEBUG] loadAllWallets - Erro ao carregar saldo para ${walletItem.name}:`, error);
          
          setAllWallets(prev => prev.map(w => 
            w.id === walletItem.id 
              ? { ...w, balance: 0, balanceSats: 0, isLoading: false }
              : w
          ));
          
          setWalletLoadingStates(prev => {
            const newState = { ...prev };
            delete newState[walletItem.id];
            return newState;
          });
          
          return {
            ...walletItem,
            balance: 0,
            balanceSats: 0,
            isLoading: false
          };
        }
      };
      
      // Carregar saldos em paralelo (máximo 3 por vez para não sobrecarregar)
      const batchSize = 3;
      for (let i = 0; i < wallets.length; i += batchSize) {
        const batch = wallets.slice(i, i + batchSize);
        await Promise.all(batch.map((wallet, batchIndex) => 
          loadWalletBalance(wallet, i + batchIndex)
        ));
        
        // Pequena pausa entre batches para não sobrecarregar
        if (i + batchSize < wallets.length) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }
      
      console.log('✅ [DEBUG] loadAllWallets - Todas as carteiras carregadas');
      
    } catch (error) {
      console.error('❌ [DEBUG] loadAllWallets - Erro ao carregar carteiras:', error);
    } finally {
      setLoadingWallets(false);
    }
  };

  useEffect(() => {
    const fetchTxDetails = async () => {
      if (!selectedTx) {
        setTxDetails(null);
        return;
      }
      try {
        setLoadingTxDetails(true);
        const resp = await fetch(`https://mempool.space/api/tx/${selectedTx.txid}`);
        if (!resp.ok) throw new Error('Falha ao carregar detalhes da transação');
        const data = await resp.json();

        const firstInput = data.vin?.[0];
        const firstOutput = data.vout?.[0];

        const walletAddress = wallet?.addresses?.bech32 || wallet?.addresses?.p2pkh || wallet?.addresses?.p2sh;

        let fromAddress: string | undefined = firstInput?.prevout?.scriptpubkey_address;
        let toAddress: string | undefined = firstOutput?.scriptpubkey_address;

        // Melhor tentativa para identificar destino quando foi "sent": pegar o primeiro vout que não é da carteira
        if (selectedTx.type === 'sent' && Array.isArray(data.vout)) {
          const out = data.vout.find((o: any) => o.scriptpubkey_address && o.scriptpubkey_address !== walletAddress);
          if (out?.scriptpubkey_address) toAddress = out.scriptpubkey_address;
          fromAddress = walletAddress;
        }

        // Quando foi "received": destino é a carteira
        if (selectedTx.type === 'received') {
          toAddress = walletAddress;
        }

        setTxDetails({ fromAddress, toAddress });
      } catch (e) {
        setTxDetails(null);
      } finally {
        setLoadingTxDetails(false);
      }
    };

    fetchTxDetails();
  }, [selectedTx]);

  const checkWallet = async () => {
    try {
      console.log('🔍 [DEBUG] checkWallet - Iniciando verificação...');
      
      // Migrar carteira atual se necessário
      await multiWalletService.migrateCurrentWallet();
      console.log('✅ [DEBUG] checkWallet - Migração concluída');
      
      // Obter carteira ativa
      const activeWallet = await multiWalletService.getActiveWallet();
      console.log('🔍 [DEBUG] checkWallet - Carteira ativa encontrada:', activeWallet ? 'SIM' : 'NÃO');
      
      if (activeWallet) {
        console.log('🔍 [DEBUG] checkWallet - Definindo hasWallet como true');
        setHasWallet(true);
        
        // Reconfigurar bitcoinService com o mnemônico da carteira ativa
        try {
          console.log('🔍 [DEBUG] checkWallet - Carregando mnemônico da carteira ativa...');
          const mnemonic = await multiWalletService.loadWalletMnemonic(activeWallet.id);
          console.log('🔍 [DEBUG] checkWallet - Mnemônico carregado:', mnemonic ? 'EXISTE' : 'NÃO EXISTE');
          
          if (mnemonic) {
            console.log('🔍 [DEBUG] checkWallet - Reconfigurando bitcoinService com mnemônico da carteira ativa...');
            const loadedWallet = await bitcoinService.instance.restoreWallet(mnemonic);
            console.log('🔍 [DEBUG] checkWallet - BitcoinService reconfigurado:', loadedWallet ? 'SIM' : 'NÃO');
            
            if (loadedWallet) {
              console.log('🔍 [DEBUG] checkWallet - Definindo wallet state...');
              setWallet(loadedWallet);
              await checkBackendAndLoadBalance(loadedWallet);
              await loadTransactions(loadedWallet);
              console.log('✅ [DEBUG] checkWallet - Carteira configurada com sucesso');
            } else {
              console.log('⚠️ [DEBUG] checkWallet - Carteira não carregada após reconfiguração');
            }
          } else {
            console.log('❌ [DEBUG] checkWallet - Mnemônico não encontrado para carteira ativa');
            setHasWallet(false);
            setWallet(null);
          }
        } catch (error) {
          console.error('❌ [DEBUG] checkWallet - Erro ao reconfigurar carteira:', error);
          // Se não conseguir reconfigurar, assumir que não há carteira
          setHasWallet(false);
          setWallet(null);
        }
      } else {
        console.log('🔍 [DEBUG] checkWallet - Nenhuma carteira ativa, definindo hasWallet como false');
        setHasWallet(false);
        setWallet(null);
      }
    } catch (error) {
      console.error('❌ [DEBUG] checkWallet - Erro ao verificar carteira:', error);
      // Se houver erro, assumir que não há carteira
      setHasWallet(false);
      setWallet(null);
    } finally {
      setIsChecking(false);
      setIsLoading(false);
      console.log('✅ [DEBUG] checkWallet - Verificação concluída');
    }
  };


  const handleRestoreWallet = () => {
    navigation.navigate('RestoreWallet');
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      // Atualizar saldo e histórico simultaneamente
      if (wallet) {
        await Promise.all([
          checkBackendAndLoadBalance(wallet),
          loadTransactions(wallet)
        ]);
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  const checkBackendAndLoadBalance = async (currentWallet: any) => {
    try {
      const isAvailable = await bitcoinService.instance.isBackendAvailable();
      setBackendAvailable(isAvailable);
      
      if (isAvailable && currentWallet) {
        // Priorizar Bech32, depois Legacy, depois P2SH
        const walletAddress = currentWallet.addresses.bech32 || currentWallet.addresses.p2pkh || currentWallet.addresses.p2sh;
        // Carregar saldo real do backend (usar Bech32 por padrão)
        const addressBalance = await bitcoinService.instance.getAddressBalance(walletAddress);
        const balanceInBTC = addressBalance.balance / 100000000;
        setBalance(balanceInBTC);
      } else {
      }
    } catch (error) {
      console.error('❌ Erro ao carregar saldo do backend:', error);
    }
  };

  const loadTransactions = async (currentWallet: any) => {
    if (!currentWallet) return;
    
    setLoadingTransactions(true);
    try {
      // Obter endereço da carteira (priorizar Bech32, depois Legacy, depois P2SH)
      const walletAddress = currentWallet.addresses.bech32 || currentWallet.addresses.p2pkh || currentWallet.addresses.p2sh;
      if (!walletAddress) {
        console.log('⚠️ Nenhum endereço da carteira encontrado');
        setTransactions([]);
        return;
      }
      
      console.log('🔍 [BITCOIN_SCREEN] Carregando transações para carteira:', {
        walletName: currentWallet.name || 'Sem nome',
        walletAddress: walletAddress,
        addressType: currentWallet.addresses.bech32 ? 'Bech32' : 
                    currentWallet.addresses.p2pkh ? 'P2PKH' : 
                    currentWallet.addresses.p2sh ? 'P2SH' : 'Desconhecido'
      });
      
      const transactions = await bitcoinService.instance.getTransactionsWithIsolation(walletAddress, 'active-wallet');
      
      console.log('✅ [BITCOIN_SCREEN] Transações carregadas:', {
        walletAddress: walletAddress,
        transactionCount: transactions.length,
        transactions: transactions.map(tx => ({
          id: tx.id,
          type: tx.type,
          amount: tx.amount,
          timestamp: new Date(tx.timestamp).toISOString()
        }))
      });
      
      setTransactions(transactions);
    } catch (error) {
      console.error('❌ Erro ao carregar transações:', error);
      setTransactions([]);
    } finally {
      setLoadingTransactions(false);
    }
  };



  const handleSend = () => {
    navigation.navigate('SendBitcoin', { wallet });
  };

  const handleReceive = () => {
    navigation.navigate('ReceiveBitcoin', { wallet });
  };

  const handleCopy = async (text: string) => {
    try {
      await Clipboard.setStringAsync(text);
      // Mostrar ícone de check temporariamente
      setCopiedItem(text);
      setTimeout(() => setCopiedItem(null), 2000); // Remove após 2 segundos
    } catch (e) {
      console.error('❌ Erro ao copiar:', e);
    }
  };

  const openInMempool = (txid: string) => {
    const url = `https://mempool.space/tx/${txid}`;
    Linking.openURL(url);
  };

  const toggleBalanceUnit = () => {
    setBalanceUnit(prev => prev === 'sats' ? 'BTC' : 'sats');
  };

  const formatBalance = () => {
    if (balanceUnit === 'sats') {
      return bitcoinService.instance.formatSatoshis(balance * 100000000);
    } else {
      return `${balance.toFixed(8)} BTC`;
    }
  };

  const formatTransactionAmount = (amount: number) => {
    if (balanceUnit === 'sats') {
      return `${amount.toLocaleString()} sats`;
    } else {
      return `${(amount / 100000000).toFixed(8)} BTC`;
    }
  };

  const formatTransactionTime = (timestamp: number) => {
    // Verificar se o timestamp é válido
    if (!timestamp || timestamp <= 0 || isNaN(timestamp)) {
      return 'Pendente';
    }
    
    const now = Date.now();
    const diff = now - timestamp;
    
    // Se o timestamp é futuro (mais de 1 hora no futuro), mostrar como pendente
    if (diff < -3600000) { // Mais de 1 hora no futuro
      return 'Pendente';
    }
    
    // Se o timestamp é muito antigo (mais de 10 anos), mostrar como pendente
    if (diff > 10 * 365 * 24 * 3600000) {
      return 'Pendente';
    }
    
    const days = Math.floor(diff / (24 * 3600000));
    const hours = Math.floor((diff % (24 * 3600000)) / 3600000);
    const minutes = Math.floor((diff % 3600000) / 60000);
    
    if (days > 0) {
      return `${days} dia${days > 1 ? 's' : ''} atrás`;
    } else if (hours > 0) {
      return `${hours}h atrás`;
    } else if (minutes > 0) {
      return `${minutes}min atrás`;
    } else {
      return 'Agora';
    }
  };

  const handleBitcoinPreferences = () => {
    navigation.navigate('BitcoinPreferences');
  };

  const handleSelectWallet = async (walletId: string) => {
    try {
      console.log('🔄 [WALLET_SWITCH] Iniciando seleção de carteira:', {
        walletId: walletId,
        allWalletsCount: allWallets.length,
        allWallets: allWallets.map(w => ({ id: w.id, name: w.name }))
      });
      
      // Verificar se temos carteiras carregadas
      if (allWallets.length === 0) {
        console.log('⚠️ [WALLET_SWITCH] Nenhuma carteira carregada, recarregando...');
        await loadAllWallets();
        await new Promise(resolve => setTimeout(resolve, 100));
        
        // Verificar novamente após recarregar
        if (allWallets.length === 0) {
          console.error('❌ [WALLET_SWITCH] Ainda não há carteiras após recarregar');
          Alert.alert('Erro', 'Nenhuma carteira encontrada no sistema');
          return;
        }
      }
      
      // Recarregar carteiras para garantir que temos os dados mais recentes
      console.log('🔍 [WALLET_SWITCH] Recarregando carteiras antes de verificar...');
      await loadAllWallets();
      
      // Aguardar mais tempo para o estado ser atualizado
      await new Promise(resolve => setTimeout(resolve, 200));
      
      // Verificar se o estado foi atualizado
      console.log('🔍 [WALLET_SWITCH] Estado após recarregar:', {
        allWalletsLength: allWallets.length,
        allWallets: allWallets.map(w => ({ id: w.id, name: w.name }))
      });
      
      // Buscar carteira novamente após recarregar
      console.log('🔍 [WALLET_SWITCH] Buscando carteira após recarregar:', {
        walletId: walletId,
        allWalletsCount: allWallets.length,
        allWallets: allWallets.map(w => ({ id: w.id, name: w.name }))
      });
      
      // Tentar encontrar a carteira no estado atual
      let walletInfo = allWallets.find(w => w.id === walletId);
      
      // Se não encontrar no estado, carregar diretamente do serviço
      if (!walletInfo) {
        console.log('⚠️ [WALLET_SWITCH] Carteira não encontrada no estado, carregando diretamente do serviço...');
        walletInfo = await multiWalletService.getWalletById(walletId);
        
        if (!walletInfo) {
          console.error('❌ [WALLET_SWITCH] Carteira não encontrada nem no estado nem no serviço:', {
            walletId: walletId,
            allWalletsCount: allWallets.length,
            availableIds: allWallets.map(w => w.id),
            allWalletsDetails: allWallets.map(w => ({ 
              id: w.id, 
              name: w.name, 
              isActive: w.isActive,
              address: w.address
            }))
          });
          // REMOVIDO: Alert.alert('Erro', 'Carteira não encontrada no sistema');
          return;
        }
        
        console.log('✅ [WALLET_SWITCH] Carteira encontrada diretamente no serviço:', walletInfo);
      } else {
        console.log('✅ [WALLET_SWITCH] Carteira encontrada no estado:', walletInfo);
      }
      
      console.log('✅ [WALLET_SWITCH] Carteira encontrada:', {
        walletId: walletId,
        walletName: walletInfo.name,
        walletInfo: walletInfo
      });
      
      // Continuar com a seleção da carteira
      await proceedWithWalletSelection(walletId, walletInfo);
      
    } catch (error) {
      console.error('❌ [WALLET_SWITCH] Erro ao selecionar carteira:', error);
      Alert.alert('Erro', 'Não foi possível ativar a carteira selecionada.');
    }
  };

  const proceedWithWalletSelection = async (walletId: string, walletInfo: any) => {
    try {
      console.log('🔍 [WALLET_SWITCH] Prosseguindo com seleção da carteira:', {
        walletId: walletId,
        walletName: walletInfo.name
      });
      
      // Limpar completamente o estado anterior
      setTransactions([]);
      setBalance(0);
      setWallet(null);
      setLoadingTransactions(true);
      
      // Limpeza forçada completa do estado
      bitcoinService.instance.forceClearAll();
      
      // Aguardar um pouco para garantir que a limpeza seja processada
      await new Promise(resolve => setTimeout(resolve, 100));
      
      // Definir como carteira ativa
      await multiWalletService.setActiveWallet(walletId);
      
      // Recarregar carteira ativa
      await checkWallet();
      await loadAllWallets();

      // Aguardar um pouco para garantir que os dados estejam prontos
      await new Promise(resolve => setTimeout(resolve, 100));

      // Navegar para a tela de detalhes da carteira com informações completas
      console.log('🔍 [WALLET_SWITCH] Navegando para WalletDetail com:', {
        walletId: walletId,
        walletInfo: walletInfo,
        walletInfoKeys: Object.keys(walletInfo || {})
      });
      
      navigation.navigate('WalletDetail', {
        walletId: walletId,
        walletInfo: walletInfo
      });
    } catch (error) {
      console.error('❌ [WALLET_SWITCH] Erro ao prosseguir com seleção:', error);
      Alert.alert('Erro', 'Não foi possível ativar a carteira selecionada.');
    }
  };


  const handleCreateWallet = async () => {
    await handleGenerateWallet();
  };

  const handleGenerateWallet = async () => {
    try {
      setIsCreating(true);
      
      // Verificar se o serviço está disponível
      if (!bitcoinService.instance) {
        throw new Error('Serviço Bitcoin não está disponível');
      }
      
      // Adicionar delay para mostrar o loading
      await new Promise(resolve => setTimeout(resolve, 1500));
      
      const wallet = await bitcoinService.instance.generateWallet();
      console.log('🔍 [DEBUG] Wallet gerada:', wallet ? 'OK' : 'NULL');
      setNewWallet(wallet);
      setShowMnemonic(true);
      console.log('✅ Modal de mnemônico exibido - clique em "Continuar" ou "Fazer Backup" para salvar a carteira');
      console.log('🔍 [DEBUG] showMnemonic:', true, 'newWallet:', wallet ? 'OK' : 'NULL');
      console.log('🔍 [DEBUG] Modal deve estar visível agora - procure por "Nova Carteira Criada!" na tela');
      console.log('🔍 [DEBUG] Estado atual - hasWallet:', hasWallet, 'isChecking:', isChecking);
      
      // Verificar se o modal está sendo renderizado
      setTimeout(() => {
        console.log('🔍 [DEBUG] Verificação do modal após 1 segundo:');
        console.log('🔍 [DEBUG] showMnemonic:', showMnemonic);
        console.log('🔍 [DEBUG] newWallet existe:', !!newWallet);
        console.log('🔍 [DEBUG] Modal deve estar renderizado agora');
      }, 1000);
    } catch (error) {
      console.error('❌ [DEBUG] Erro ao gerar carteira:', error);
      const errorMessage = error instanceof Error ? error.message : 'Erro desconhecido';
      Alert.alert(
        'Erro ao Gerar Carteira', 
        `Não foi possível gerar a carteira: ${errorMessage}\n\nTente novamente ou reinicie o aplicativo.`
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleConfirmMnemonic = async () => {
    try {
      if (!newWallet) {
        // REMOVIDO: Alert.alert('Erro', 'Carteira não encontrada');
        return;
      }

      console.log('🔍 [DEBUG] handleConfirmMnemonic - Iniciando salvamento da nova carteira...');

      // Gerar nome único para a nova carteira
      const uniqueName = await multiWalletService.generateUniqueWalletName();
      console.log('🔍 [DEBUG] handleConfirmMnemonic - Nome único gerado:', uniqueName);
      
      // Salvar nova carteira no sistema de múltiplas carteiras
      const walletInfo = {
        id: multiWalletService.generateWalletId(),
        name: uniqueName,
        address: newWallet.addresses?.bech32 || newWallet.addresses?.p2pkh || 'N/A',
        balance: 0,
        isActive: true,
        createdAt: new Date().toISOString(),
        mnemonic: newWallet.mnemonic || ''
      };

      console.log('🔍 [DEBUG] handleConfirmMnemonic - Salvando no multiWalletService...', walletInfo);
      await multiWalletService.addWallet(walletInfo);
      console.log('✅ [DEBUG] handleConfirmMnemonic - Carteira salva no multiWalletService');

      // Fechar modal primeiro para evitar flash
      console.log('🔍 [DEBUG] handleConfirmMnemonic - Fechando modal...');
      setShowMnemonic(false);
      setNewWallet(null);
      console.log('✅ [DEBUG] handleConfirmMnemonic - Modal fechado');
      
      // Definir estados diretamente para garantir que a interface seja atualizada
      console.log('🔍 [DEBUG] handleConfirmMnemonic - Definindo estados da interface...');
      setHasWallet(true);
      setWallet(newWallet);
      console.log('✅ [DEBUG] handleConfirmMnemonic - Estados definidos');
      
      // Recarregar carteiras após definir os estados
      console.log('🔍 [DEBUG] handleConfirmMnemonic - Recarregando carteiras...');
      await loadAllWallets();
      console.log('✅ [DEBUG] handleConfirmMnemonic - Carteiras recarregadas');
      
      // Carregar saldo e transações
      console.log('🔍 [DEBUG] handleConfirmMnemonic - Carregando saldo e transações...');
      await checkBackendAndLoadBalance(newWallet);
      await loadTransactions(newWallet);
      console.log('✅ [DEBUG] handleConfirmMnemonic - Saldo e transações carregados');

    } catch (error) {
      console.error('❌ [DEBUG] handleConfirmMnemonic - Erro ao salvar nova carteira:', error);
      Alert.alert('Erro', 'Não foi possível salvar a nova carteira.');
    }
  };

  const handleBackupNow = async () => {
    try {
      // Mostrar modal de seleção de carteira para backup
      setShowBackupModal(true);
    } catch (error) {
      console.error('Erro ao abrir modal de backup:', error);
      Alert.alert('Erro', 'Não foi possível abrir as opções de backup');
    }
  };

  const handleBackupWallet = async (walletToBackup: any) => {
    try {
      console.log('🔍 [DEBUG] handleBackupWallet - Fazendo backup da carteira:', walletToBackup.name);
      console.log('🔍 [DEBUG] handleBackupWallet - ID da carteira:', walletToBackup.id);
      console.log('🔍 [DEBUG] handleBackupWallet - Mnemonic da carteira:', walletToBackup.mnemonic ? 'EXISTE' : 'NÃO EXISTE');
      console.log('🔍 [DEBUG] handleBackupWallet - Mnemonic completo:', walletToBackup.mnemonic);
      
      // Tentar carregar o mnemônico diretamente do multiWalletService
      const directMnemonic = await multiWalletService.loadWalletMnemonic(walletToBackup.id);
      console.log('🔍 [DEBUG] handleBackupWallet - Mnemonic direto do service:', directMnemonic ? 'EXISTE' : 'NÃO EXISTE');
      console.log('🔍 [DEBUG] handleBackupWallet - Mnemonic direto completo:', directMnemonic);
      
      const mnemonic = directMnemonic || walletToBackup.mnemonic;
      
      if (!mnemonic) {
        console.log('❌ [DEBUG] handleBackupWallet - Mnemonic não encontrado para:', walletToBackup.name);
        Alert.alert('Erro', `Palavras-chave da ${walletToBackup.name} não encontradas`);
        return;
      }

      console.log('✅ [DEBUG] handleBackupWallet - Mnemonic encontrado, criando backup...');
      const backupText = `Backup da Carteira Bitcoin - ${walletToBackup.name}\n\nPalavras-chave:\n${mnemonic}`;

      // Criar arquivo temporário
      const fileName = `backup-${walletToBackup.name.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}.txt`;
      const fileUri = `${FileSystem.documentDirectory}${fileName}`;
      
      // Escrever o backup no arquivo
      await FileSystem.writeAsStringAsync(fileUri, backupText, {
        encoding: FileSystem.EncodingType.UTF8,
      });

      // Compartilhar o arquivo
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'text/plain',
          dialogTitle: `Backup da ${walletToBackup.name}`,
        });
      } else {
        // Fallback: copiar para clipboard
        await Clipboard.setStringAsync(backupText);
        Alert.alert('Backup Copiado', `As palavras-chave da ${walletToBackup.name} foram copiadas para a área de transferência`);
      }
      
      // Fechar modais após backup
      setShowBackupModal(false);
      setShowMnemonic(false);
      setNewWallet(null);
    } catch (error) {
      console.error('Erro ao fazer backup:', error);
      Alert.alert('Erro', 'Não foi possível fazer o backup das palavras-chave');
    }
  };

  const shareBackup = async () => {
    try {
      // Verificar se temos as palavras-chave
      const mnemonic = newWallet?.mnemonic || newWallet?.seedPhrase || '';
      
      if (!mnemonic) {
        Alert.alert('Erro', 'Palavras-chave não encontradas');
        return;
      }

      const backupText = `Backup da Carteira Bitcoin\n\nPalavras-chave:\n${mnemonic}`;

      // Criar arquivo temporário
      const fileName = `backup-carteira-${Date.now()}.txt`;
      const fileUri = `${FileSystem.documentDirectory}${fileName}`;
      
      // Escrever o backup no arquivo
      await FileSystem.writeAsStringAsync(fileUri, backupText, {
        encoding: FileSystem.EncodingType.UTF8,
      });

      // Compartilhar o arquivo
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'text/plain',
          dialogTitle: 'Compartilhar Backup da Carteira',
        });
      } else {
        // Fallback: copiar para clipboard
        await Clipboard.setStringAsync(backupText);
      }
      
      // Salvar carteira após backup
      handleConfirmMnemonic();
    } catch (error) {
      console.error('Erro ao fazer backup:', error);
      Alert.alert('Erro', 'Não foi possível fazer o backup das palavras-chave');
    }
  };



  const handleDeleteWallet = () => {
    Alert.alert(
      'Deletar Carteira',
      'Certifique-se de ter anotado suas palavras-chave',
      [
        {
          text: 'Cancelar',
          style: 'cancel',
        },
        {
          text: 'Deletar',
          style: 'destructive',
          onPress: async () => {
            try {
              await bitcoinService.instance.deleteWallet();
              setHasWallet(false);
            } catch (error) {
              console.error('❌ [DEBUG] handleDeleteWallet - Erro ao deletar carteira:', error);
              Alert.alert('Erro', 'Falha ao deletar carteira');
            }
          },
        },
      ]
    );
  };







  if (isChecking) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <Text style={styles.loadingText}>Verificando carteira...</Text>
        </View>
      </SafeAreaView>
    );
  }

  // Se não há carteira, mostrar a tela de criação
  if (!hasWallet && !isChecking) {
    return (
      <View style={styles.container}>
        <View style={styles.content}>
          <View style={styles.bitcoinSection}>
            <Text style={styles.welcomeTitle}>Bem-vindo ao Bitcoin</Text>
            <Text style={styles.welcomeText}>
              Crie sua carteira não-custodial e tenha controle total sobre seus bitcoins.
            </Text>
          </View>

          {/* Opções de carteira */}
          <View style={styles.walletOptions}>
            <TouchableOpacity
              style={[styles.primaryOption, isCreating && styles.primaryOptionDisabled]}
              onPress={handleCreateWallet}
              activeOpacity={0.8}
              disabled={isCreating}
            >
              {isCreating ? (
                <View style={styles.loadingContainer}>
                  <ActivityIndicator size="small" color={colors.text.onPrimary} style={styles.loadingSpinner} />
                  <Text style={styles.primaryOptionText}>Criando Carteira...</Text>
                </View>
              ) : (
                <Text style={styles.primaryOptionText}>Criar Nova Carteira</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.secondaryOption}
              onPress={handleRestoreWallet}
              activeOpacity={0.8}
            >
              <Text style={styles.secondaryOptionText}>Restaurar Carteira</Text>
            </TouchableOpacity>
            
          </View>
        </View>

        {/* Modal de Nova Carteira - Na tela de criação também */}
        {showMnemonic && (
          <Modal
            visible={showMnemonic}
            animationType="slide"
            presentationStyle="fullScreen"
            transparent={false}
            onRequestClose={() => {
              console.log('🔍 [DEBUG] Modal fechado pelo usuário (tela de criação)');
              setShowMnemonic(false);
            }}
          >
            <SafeAreaView style={styles.modalContainer}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Nova Carteira Criada!</Text>
                <Text style={styles.modalSubtitle}>Anote suas palavras-chave</Text>
              </View>
              
              {/* REMOVIDO: {!newWallet && (
                <View style={styles.errorContainer}>
                  <Text style={styles.errorText}>Erro: Carteira não encontrada</Text>
                </View>
              )} */}

              <ScrollView style={styles.modalContent}>
                {/* Aviso de Segurança */}
                <View style={styles.warningContainer}>
                  <Text style={styles.warningIcon}>⚠️</Text>
                  <Text style={styles.warningTitle}>Importante</Text>
                  <Text style={styles.warningText}>
                    Anote suas palavras-chave em um local seguro. Se você perder estas palavras-chave, 
                    perderá acesso permanente aos seus bitcoins.
                  </Text>
                </View>

                {/* Palavras-chave */}
                <View style={styles.mnemonicContainer}>
                  <Text style={styles.createWalletTitle}>Suas palavras-chave:</Text>
                  <View style={styles.mnemonicWords}>
                    {newWallet?.mnemonic ? newWallet.mnemonic.split(' ').map((word: string, index: number) => (
                      <View key={index} style={styles.mnemonicWord}>
                        <Text style={styles.mnemonicWordNumber}>{index + 1}</Text>
                        <Text style={styles.mnemonicWordText}>{word}</Text>
                      </View>
                    )) : (
                      <Text style={styles.errorText}>Erro: Palavras-chave não encontradas</Text>
                    )}
                  </View>
                </View>

                {/* Botões */}
                <View style={styles.modalButtonContainer}>
                  <TouchableOpacity
                    style={styles.modalButton}
                    onPress={() => {
                      console.log('🔍 [DEBUG] Botão "Fazer Backup" clicado (tela de criação)');
                      handleBackupNow();
                    }}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.modalButtonText}>Fazer Backup</Text>
                  </TouchableOpacity>
                  
                  <TouchableOpacity
                    style={styles.modalButton}
                    onPress={() => {
                      console.log('🔍 [DEBUG] Botão "Continuar" clicado (tela de criação)');
                      handleConfirmMnemonic();
                    }}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.modalButtonText}>Continuar</Text>
                  </TouchableOpacity>
                </View>
                
                {/* Botão Cancelar */}
                <TouchableOpacity
                  style={styles.cancelButton}
                  onPress={() => {
                    console.log('🔍 [DEBUG] Botão "Cancelar" clicado (tela de criação)');
                    setShowMnemonic(false);
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={styles.cancelButtonText}>Cancelar</Text>
                </TouchableOpacity>
                
                {/* Indicador de instrução */}
                <View style={styles.instructionContainer}>
                  <Text style={styles.instructionText}>
                    ⚠️ Clique em "Continuar" ou "Fazer Backup" para salvar sua nova carteira
                  </Text>
                </View>
              </ScrollView>
            </SafeAreaView>
          </Modal>
        )}

      </View>
    );
  }

  // Se há carteira, mostrar a interface da carteira
  // REMOVIDO: if (!wallet) {
  //   return (
  //     <SafeAreaView style={styles.container}>
  //       <View style={styles.errorContainer}>
  //         <Text style={styles.errorText}>Carteira não encontrada</Text>
  //         <TouchableOpacity
  //           style={styles.errorButton}
  //           onPress={() => navigation.navigate('Bitcoin')}
  //         >
  //           <Text style={styles.errorButtonText}>Voltar</Text>
  //         </TouchableOpacity>
  //       </View>
  //     </SafeAreaView>
  //   );
  // }

  // Estilos dinâmicos baseados no dispositivo
  const dynamicStyles = StyleSheet.create({
    topHeader: {
      ...styles.topHeader,
      paddingTop: deviceInfo.isIPhone11 ? spacing.sm : spacing.md,
      paddingBottom: deviceInfo.isSmallScreen ? spacing.sm : spacing.md,
    },
    title: {
      ...styles.title,
      fontSize: deviceInfo.isSmallScreen ? 20 : 24,
    },
    subtitle: {
      ...styles.subtitle,
      fontSize: deviceInfo.isSmallScreen ? 14 : 16,
    },
  });

  return (
    <SafeAreaView style={styles.container}>
      {/* Header simplificado */}
      <View style={styles.topHeader}>
        <TouchableOpacity
          style={styles.headerButton}
          onPress={handleBitcoinPreferences}
        >
          <Ionicons name="menu-outline" size={24} color={colors.text.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />
        }
      >
        {/* Cards de Carteiras */}
        {loadingWallets && (
          <View style={styles.walletsLoadingHeader}>
            <ActivityIndicator size="small" color={colors.primary.main} />
            <Text style={styles.walletsLoadingText}>Carregando carteiras...</Text>
          </View>
        )}
        
        <ScrollView 
          horizontal 
          showsHorizontalScrollIndicator={false}
          style={styles.walletsScrollView}
          contentContainerStyle={styles.walletsScrollContent}
        >
          {allWallets.map((walletItem, index) => (
            <TouchableOpacity
              key={walletItem.id}
              style={[
                styles.walletCard,
                walletItem.isActive && styles.activeWalletCard
              ]}
              onPress={() => handleSelectWallet(walletItem.id)}
            >
              <View style={styles.walletCardHeader}>
                <Text style={[
                  styles.walletCardName,
                  walletItem.isActive && styles.activeWalletCardName
                ]}>
                  {walletItem.name}
                </Text>
                {walletItem.isActive && (
                  <Ionicons name="checkmark-circle" size={16} color={colors.primary.main} />
                )}
              </View>
              
              <View style={styles.walletCardBalance}>
                {walletItem.isLoading || walletLoadingStates[walletItem.id] ? (
                  <View style={styles.walletLoadingContainer}>
                    <ActivityIndicator size="small" color={colors.primary.main} />
                    <Text style={styles.walletLoadingText}>Carregando...</Text>
                  </View>
                ) : (
                  <>
                    <Text style={styles.walletBalanceAmount}>
                      {walletItem.balanceSats ? 
                        (balanceUnit === 'sats' ? 
                          walletItem.balanceSats.toLocaleString('pt-BR') : 
                          walletItem.balance.toFixed(8)
                        ) : 
                        '0'
                      }
                    </Text>
                    <Text style={styles.walletBalanceUnit}>
                      {balanceUnit === 'sats' ? 'sats' : 'BTC'}
                    </Text>
                  </>
                )}
              </View>

              {!walletItem.isLoading && !walletLoadingStates[walletItem.id] && (!walletItem.balanceSats || walletItem.balanceSats === 0) && (
                <Text style={styles.walletEmptyText}>
                  Carteira vazia
                </Text>
              )}
            </TouchableOpacity>
          ))}
          
          {/* Card Criar Nova Carteira */}
          <TouchableOpacity
            style={[styles.walletCard, styles.createWalletCard]}
            onPress={handleCreateWallet}
            activeOpacity={0.8}
            disabled={isCreating}
          >
            <Ionicons
              name={isCreating ? "hourglass-outline" : "add-circle-outline"}
              size={20}
              color={colors.primary.main}
              style={styles.createWalletIcon}
            />
            <View style={styles.walletCardBalance}>
              {isCreating ? (
                <View style={styles.creatingContainer}>
                  <ActivityIndicator size="small" color={colors.primary.main} style={styles.creatingSpinner} />
                  <Text style={styles.creatingText}>Criando...</Text>
                </View>
              ) : (
                <Text style={styles.createWalletCardText}>
                  Criar nova carteira
                </Text>
              )}
            </View>
          </TouchableOpacity>
        </ScrollView>

        {/* Transaction History */}
        <View style={styles.historyContainer}>
          <View style={styles.historyHeader}>
            <Text style={styles.historyTitle}>Histórico</Text>
          </View>
          {loadingTransactions ? (
            <View style={styles.historyLoading}>
              <Text style={styles.historyLoadingText}>Carregando transações...</Text>
            </View>
          ) : transactions.length > 0 ? (
            <View style={styles.transactionsList}>
              {(showAllTransactions ? transactions : transactions.slice(0, 3)).map((tx) => (
                <TouchableOpacity key={tx.id} style={styles.transactionItem} onPress={() => {
                  console.log('🔍 [TX SELECT] Transação selecionada:', {
                    id: tx.id,
                    txid: tx.txid,
                    type: tx.type,
                    amount: tx.amount,
                    timestamp: tx.timestamp,
                    confirmations: tx.confirmations,
                    fullTx: tx
                  });
                  setSelectedTx(tx);
                }}>
                  <View style={styles.transactionIcon}>
                    <Text style={styles.transactionIconText}>
                      {tx.type === 'received' ? '↓' : '↑'}
                    </Text>
                  </View>
                  <View style={styles.transactionDetails}>
                    <Text style={styles.transactionType}>
                      {(tx.confirmations ?? 0) === 0
                        ? 'Pendente'
                        : tx.type === 'received'
                        ? 'Recebido'
                        : 'Enviado'}
                    </Text>
                    <Text style={styles.transactionTime}>
                      {formatTransactionTime(tx.timestamp)}
                    </Text>
                  </View>
                  <View style={styles.transactionAmount}>
                    <Text style={[
                      styles.transactionAmountText,
                      { color: tx.type === 'received' ? '#51cf66' : '#ff6b6b' }
                    ]}>
                      {tx.type === 'received' ? '+' : '-'}{formatTransactionAmount(tx.amount)}
                    </Text>
                    <Text style={styles.transactionConfirmations}>
                      {tx.confirmations} confirmações
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
              {transactions.length > 3 && (
                <TouchableOpacity
                  style={styles.viewAllButton}
                  onPress={() => setShowAllTransactions(prev => !prev)}
                >
                  <Text style={styles.viewAllText}>
                    {showAllTransactions ? 'Ver menos' : 'Ver todas as transações'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            <View style={styles.noTransactions}>
              <Text style={styles.noTransactionsText}>Nenhuma transação ainda</Text>
            </View>
          )}
        </View>

      </ScrollView>


      {/* Modal de detalhes da transação */}
      <Modal
        visible={!!selectedTx}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setSelectedTx(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Detalhes da Transação</Text>

            {loadingTxDetails ? (
              <Text style={styles.modalLoading}>Carregando...</Text>
            ) : (
              <View style={styles.modalBody}>
                {(() => {
                  console.log('🔍 [MODAL DEBUG] Dados do modal:', {
                    selectedTx: selectedTx,
                    txDetails: txDetails,
                    selectedTxId: selectedTx?.id,
                    selectedTxTxid: selectedTx?.txid,
                    fromAddress: txDetails?.fromAddress,
                    toAddress: txDetails?.toAddress
                  });
                  return null;
                })()}
                
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>De</Text>
                  <View style={styles.detailValueContainer}>
                    <Text style={styles.detailValueFull}>
                      {txDetails?.fromAddress || 'Desconhecido'}
                    </Text>
                    {txDetails?.fromAddress ? (
                      <TouchableOpacity onPress={() => handleCopy(txDetails.fromAddress!)} style={styles.copyBtn}>
                        {copiedItem === txDetails.fromAddress ? (
                          <Text style={styles.copyBtnText}>✓ Copiado</Text>
                        ) : (
                          <Text style={styles.copyBtnText}>Copiar</Text>
                        )}
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>

                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Para</Text>
                  <View style={styles.detailValueContainer}>
                    <Text style={styles.detailValueFull}>
                      {txDetails?.toAddress || 'Desconhecido'}
                    </Text>
                    {txDetails?.toAddress ? (
                      <TouchableOpacity onPress={() => handleCopy(txDetails.toAddress!)} style={styles.copyBtn}>
                        {copiedItem === txDetails.toAddress ? (
                          <Text style={styles.copyBtnText}>✓ Copiado</Text>
                        ) : (
                          <Text style={styles.copyBtnText}>Copiar</Text>
                        )}
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>

                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>TXID</Text>
                  <View style={styles.detailValueContainer}>
                    <Text style={styles.detailValueFull}>
                      {(() => {
                        const txid = selectedTx?.txid || selectedTx?.id;
                        // Validar se o TXID é uma string hexadecimal válida
                        if (!txid || typeof txid !== 'string' || txid === 'unknown' || txid.length < 10) {
                          console.warn('⚠️ [TXID VALIDATION] TXID inválido:', txid);
                          return 'TXID inválido';
                        }
                        return txid;
                      })()}
                    </Text>
                    {(() => {
                      const txid = selectedTx?.txid || selectedTx?.id;
                      return txid && typeof txid === 'string' && txid !== 'unknown' && txid.length >= 10 ? (
                        <TouchableOpacity onPress={() => handleCopy(txid)} style={styles.copyBtn}>
                          {copiedItem === txid ? (
                            <Text style={styles.copyBtnText}>✓ Copiado</Text>
                          ) : (
                            <Text style={styles.copyBtnText}>Copiar</Text>
                          )}
                        </TouchableOpacity>
                      ) : null;
                    })()}
                  </View>
                </View>

                <TouchableOpacity style={styles.mempoolButton} onPress={() => {
                  const txid = selectedTx?.txid || selectedTx?.id;
                  if (txid && typeof txid === 'string' && txid !== 'unknown' && txid.length >= 10) {
                    openInMempool(txid);
                  } else {
                    Alert.alert('Erro', 'TXID inválido para visualizar na mempool');
                  }
                }}>
                  <Text style={styles.mempoolButtonText}>Ver na mempool</Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCloseButton} onPress={() => setSelectedTx(null)}>
                <Text style={styles.modalCloseText}>Fechar</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal de Nova Carteira - Global */}
      {showMnemonic && (
        <Modal
          visible={showMnemonic}
          animationType="slide"
          presentationStyle="fullScreen"
          transparent={false}
          onRequestClose={() => {
            console.log('🔍 [DEBUG] Modal fechado pelo usuário');
            setShowMnemonic(false);
          }}
        >
          <SafeAreaView style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Nova Carteira Criada!</Text>
              <Text style={styles.modalSubtitle}>Anote suas palavras-chave</Text>
            </View>
            
            {/* REMOVIDO: {!newWallet && (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText}>Erro: Carteira não encontrada</Text>
              </View>
            )} */}

            <ScrollView style={styles.modalContent}>
              {/* Aviso de Segurança */}
              <View style={styles.warningContainer}>
                <Text style={styles.warningIcon}>⚠️</Text>
                <Text style={styles.warningTitle}>Importante</Text>
                <Text style={styles.warningText}>
                  Anote suas palavras-chave em um local seguro. Se você perder estas palavras-chave, 
                  perderá acesso permanente aos seus bitcoins.
                </Text>
              </View>

              {/* Palavras-chave */}
              <View style={styles.mnemonicContainer}>
                <Text style={styles.createWalletTitle}>Suas palavras-chave:</Text>
                <View style={styles.mnemonicWords}>
                  {newWallet?.mnemonic ? newWallet.mnemonic.split(' ').map((word: string, index: number) => (
                    <View key={index} style={styles.mnemonicWord}>
                      <Text style={styles.mnemonicWordNumber}>{index + 1}</Text>
                      <Text style={styles.mnemonicWordText}>{word}</Text>
                    </View>
                  )) : (
                    <Text style={styles.errorText}>Erro: Palavras-chave não encontradas</Text>
                  )}
                </View>
              </View>

              {/* Botões */}
              <View style={styles.modalButtonContainer}>
                <TouchableOpacity
                  style={styles.modalButton}
                  onPress={() => {
                    console.log('🔍 [DEBUG] Botão "Fazer Backup" clicado');
                    handleBackupNow();
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={styles.modalButtonText}>Fazer Backup</Text>
                </TouchableOpacity>
                
                <TouchableOpacity
                  style={styles.modalButton}
                  onPress={() => {
                    console.log('🔍 [DEBUG] Botão "Continuar" clicado');
                    handleConfirmMnemonic();
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={styles.modalButtonText}>Continuar</Text>
                </TouchableOpacity>
              </View>
              
              {/* Botão Cancelar */}
              <TouchableOpacity
                style={styles.cancelButton}
                onPress={() => {
                  console.log('🔍 [DEBUG] Botão "Cancelar" clicado');
                  setShowMnemonic(false);
                }}
                activeOpacity={0.7}
              >
                <Text style={styles.cancelButtonText}>Cancelar</Text>
              </TouchableOpacity>
              
              {/* Indicador de instrução */}
              <View style={styles.instructionContainer}>
                <Text style={styles.instructionText}>
                  ⚠️ Clique em "Continuar" ou "Fazer Backup" para salvar sua nova carteira
                </Text>
              </View>
            </ScrollView>
          </SafeAreaView>
        </Modal>
      )}

      {/* Modal de Seleção de Carteira para Backup */}
      <Modal
        visible={showBackupModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowBackupModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.backupModalContent}>
            <Text style={styles.backupModalTitle}>Fazer Backup</Text>
            <Text style={styles.backupModalSubtitle}>Escolha qual carteira fazer backup:</Text>
            
            <ScrollView style={styles.backupWalletsList}>
              {allWallets.map((walletItem) => (
                <TouchableOpacity
                  key={walletItem.id}
                  style={styles.backupWalletItem}
                  onPress={() => handleBackupWallet(walletItem)}
                >
                  <View style={styles.backupWalletInfo}>
                    <Text style={styles.backupWalletName}>{walletItem.name}</Text>
                    <Text style={styles.backupWalletAddress}>
                      {walletItem.address ? `${walletItem.address.substring(0, 20)}...` : 'Endereço não disponível'}
                    </Text>
                  </View>
                  <Ionicons name="download-outline" size={24} color={colors.primary.main} />
                </TouchableOpacity>
              ))}
            </ScrollView>
            
            <TouchableOpacity
              style={styles.backupModalCloseButton}
              onPress={() => setShowBackupModal(false)}
            >
              <Text style={styles.backupModalCloseText}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },
  content: {
    flex: 1,
    paddingHorizontal: Math.max(16, spacing.screenPadding * 0.8),
    paddingVertical: Math.max(10, spacing.screenPadding * 0.4),
    justifyContent: 'center',
  },
  bitcoinSection: {
    alignItems: 'center',
  },
  bitcoinTitle: {
    fontSize: 32,
    fontWeight: '700',
    color: colors.text.primary,
    marginBottom: spacing.sm,
  },
  bitcoinSubtitle: {
    fontSize: 18,
    color: colors.text.secondary,
    marginBottom: spacing.xl,
  },
  walletExistsCard: {
    backgroundColor: colors.background.secondary,
    borderRadius: 12,
    padding: spacing.lg,
    marginTop: spacing.sm,
    alignItems: 'center',
  },
  walletExistsTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.primary.main,
    marginBottom: spacing.sm,
  },
  walletExistsText: {
    fontSize: 14,
    color: colors.text.secondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  welcomeCard: {
    backgroundColor: colors.background.secondary,
    borderRadius: 12,
    padding: spacing.lg,
    marginTop: spacing.sm,
    alignItems: 'center',
  },
  welcomeTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.primary.main,
    marginBottom: spacing.sm,
  },
  welcomeText: {
    fontSize: 14,
    color: colors.text.secondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  walletOptions: {
    paddingHorizontal: spacing.lg,
    marginTop: spacing.lg,
  },
  primaryOption: {
    backgroundColor: colors.primary.main,
    borderRadius: 25,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  primaryOptionText: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.text.onPrimary,
  },
  primaryOptionDisabled: {
    backgroundColor: colors.primary.light,
    opacity: 0.7,
  },
  loadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 24, // Altura fixa para manter o botão do mesmo tamanho
  },
  loadingSpinner: {
    marginRight: spacing.sm,
  },
  secondaryOption: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: colors.border.medium,
    borderRadius: 25,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
  },
  secondaryOptionText: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.text.primary,
  },
  bottomButtons: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 20,
    paddingBottom: 30,
    backgroundColor: colors.background.secondary,
  },
  bottomButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: 16,
    marginHorizontal: spacing.sm,
  },
  bottomButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text.primary,
  },
  // Novos estilos para a interface da carteira
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    backgroundColor: colors.background.primary,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.light,
  },
  backButton: {
    padding: spacing.sm,
    marginRight: spacing.md,
  },
  headerContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSpacer: {
    width: 40,
  },
  headerButton: {
    padding: spacing.sm,
    borderRadius: spacing.borderRadius.sm,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.text.primary,
    marginRight: spacing.xs,
  },
  subtitle: {
    fontSize: 16,
    color: colors.text.secondary,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.background.primary,
    paddingHorizontal: spacing.xl,
  },
  errorText: {
    fontSize: 18,
    color: colors.text.primary,
    marginBottom: spacing.lg,
    textAlign: 'center',
  },
  errorButton: {
    backgroundColor: colors.primary.main,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: 25,
  },
  errorButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text.onPrimary,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 120, // Espaço para os botões de ação
  },
  // Estilos dos cards de carteiras
  walletsScrollView: {
    marginBottom: spacing.lg,
  },
  walletsScrollContent: {
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },
  walletCard: {
    width: 280,
    backgroundColor: colors.background.secondary,
    borderRadius: 16,
    padding: spacing.lg,
    marginRight: spacing.md,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  activeWalletCard: {
    borderColor: colors.primary.main,
    backgroundColor: colors.background.tertiary,
  },
  walletCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  walletCardName: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text.primary,
  },
  activeWalletCardName: {
    color: colors.primary.main,
  },
  walletCardBalance: {
    marginBottom: spacing.lg,
  },
  walletBalanceAmount: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.text.primary,
    marginBottom: spacing.xs,
  },
  walletBalanceUnit: {
    fontSize: 14,
    color: colors.text.secondary,
  },
  walletLoadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  walletLoadingText: {
    fontSize: 12,
    color: colors.text.secondary,
  },
  walletsLoadingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    marginBottom: spacing.sm,
  },
  walletsLoadingText: {
    fontSize: 14,
    color: colors.text.secondary,
  },
  walletEmptyText: {
    fontSize: 14,
    color: colors.text.secondary,
    textAlign: 'center',
    fontStyle: 'italic',
  },
  // Estilos para o card "Criar Nova Carteira"
  createWalletCard: {
    borderColor: colors.primary.main,
    borderWidth: 2,
    borderStyle: 'dashed',
    backgroundColor: colors.background.primary,
  },
  createWalletCardName: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.primary.main,
  },
  createWalletCardText: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.primary.main,
    textAlign: 'center',
  },
  createWalletIcon: {
    position: 'absolute',
    top: spacing.md,
    right: spacing.md,
  },
  creatingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  creatingSpinner: {
    marginRight: spacing.sm,
  },
  creatingText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.primary.main,
  },
  // Estilos para o modal de backup
  backupModalContent: {
    backgroundColor: colors.background.primary,
    borderRadius: 16,
    padding: spacing.lg,
    margin: spacing.lg,
    maxHeight: '80%',
    minHeight: 300,
  },
  backupModalTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.text.primary,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  backupModalSubtitle: {
    fontSize: 14,
    color: colors.text.secondary,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  backupWalletsList: {
    maxHeight: 300,
    marginBottom: spacing.lg,
  },
  backupWalletItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.background.secondary,
    borderRadius: 12,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border.light,
  },
  backupWalletInfo: {
    flex: 1,
  },
  backupWalletName: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text.primary,
    marginBottom: spacing.xs,
  },
  backupWalletAddress: {
    fontSize: 12,
    color: colors.text.secondary,
  },
  backupModalCloseButton: {
    backgroundColor: colors.background.tertiary,
    borderRadius: 12,
    padding: spacing.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border.light,
  },
  backupModalCloseText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text.primary,
  },
  balanceCard: {
    backgroundColor: colors.background.secondary,
    borderRadius: 16,
    padding: spacing.xl,
    marginHorizontal: spacing.lg,
    marginTop: spacing.xl,
    marginBottom: spacing.lg,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border.light,
  },
  balanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  unitToggle: {
    marginLeft: spacing.sm,
    padding: spacing.xs,
  },
  unitToggleText: {
    color: colors.text.secondary,
    fontSize: 16,
    fontWeight: '500',
  },
  balanceLabel: {
    fontSize: 16,
    color: colors.text.secondary,
  },
  balanceAmount: {
    fontSize: 32,
    fontWeight: '700',
    color: colors.text.primary,
  },
  balanceSubtext: {
    fontSize: 14,
    color: colors.text.secondary,
    textAlign: 'center',
  },
  historyContainer: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.lg,
  },
  historyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  historyTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.text.primary,
  },
  historyLoading: {
    padding: spacing.lg,
    alignItems: 'center',
  },
  historyLoadingText: {
    fontSize: 14,
    color: colors.text.secondary,
  },
  transactionsList: {
    backgroundColor: colors.background.secondary,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border.light,
  },
  transactionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.light,
  },
  transactionIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.background.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  transactionIconText: {
    fontSize: 18,
    color: colors.text.primary,
  },
  transactionDetails: {
    flex: 1,
  },
  transactionType: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text.primary,
  },
  transactionTime: {
    fontSize: 12,
    color: colors.text.secondary,
    marginTop: 2,
  },
  transactionAmount: {
    alignItems: 'flex-end',
  },
  transactionAmountText: {
    fontSize: 16,
    fontWeight: '600',
  },
  transactionConfirmations: {
    fontSize: 12,
    color: colors.text.secondary,
    marginTop: 2,
  },
  viewAllButton: {
    padding: spacing.md,
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.border.light,
  },
  viewAllText: {
    fontSize: 14,
    color: colors.primary.main,
    fontWeight: '600',
  },
  noTransactions: {
    backgroundColor: colors.background.secondary,
    borderRadius: 12,
    padding: spacing.lg,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border.light,
  },
  noTransactionsText: {
    fontSize: 14,
    color: colors.text.secondary,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  modalLoading: {
    fontSize: 14,
    color: colors.text.secondary,
  },
  modalBody: {
    gap: spacing.md,
  },
  detailRow: {
    gap: spacing.xs,
  },
  detailLabel: {
    fontSize: 12,
    color: colors.text.secondary,
  },
  detailValueContainer: {
    flexDirection: 'column',
    gap: spacing.sm,
  },
  detailValue: {
    flex: 1,
    fontSize: 14,
    color: colors.text.primary,
    backgroundColor: colors.background.primary,
    padding: spacing.sm,
    borderRadius: 8,
  },
  detailValueFull: {
    flex: 1,
    fontSize: 12,
    color: colors.text.primary,
    backgroundColor: colors.background.primary,
    padding: spacing.sm,
    borderRadius: 8,
    marginBottom: spacing.xs,
    lineHeight: 18,
    minHeight: 40,
    textAlignVertical: 'top',
  },
  copyBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.background.tertiary,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border.light,
    alignSelf: 'flex-start',
    marginBottom: spacing.sm,
  },
  copyBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text.primary,
  },
  mempoolButton: {
    marginTop: spacing.sm,
    backgroundColor: colors.primary.main,
    paddingVertical: spacing.md,
    borderRadius: 10,
    alignItems: 'center',
  },
  mempoolButtonText: {
    color: colors.text.onPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  modalActions: {
    marginTop: spacing.lg,
    alignItems: 'center',
  },
  modalCloseButton: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    backgroundColor: colors.background.tertiary,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border.light,
  },
  modalCloseText: {
    color: colors.text.primary,
    fontSize: 14,
    fontWeight: '600',
  },
  // Estilos dos novos modais
  modalContainer: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.light,
  },
  modalHeaderSpacer: {
    width: 60,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.text.primary,
    marginBottom: spacing.md,
  },
  modalSubtitle: {
    fontSize: 14,
    color: colors.text.secondary,
    marginTop: 4,
  },
  // Estilos do modal de criação
  modalContent: {
    backgroundColor: colors.background.secondary,
    borderRadius: 12,
    padding: spacing.lg,
    width: '100%',
    maxWidth: 480,
    borderWidth: 1,
    borderColor: colors.border.light,
  },
  loadingText: {
    fontSize: 18,
    color: colors.text.primary,
    marginTop: spacing.lg,
  },
  loadingSubtext: {
    fontSize: 14,
    color: colors.text.secondary,
    marginTop: spacing.sm,
  },
  warningContainer: {
    alignItems: 'center',
    padding: spacing.md,
    backgroundColor: colors.background.secondary,
    borderRadius: 12,
    marginBottom: spacing.lg,
  },
  warningIcon: {
    fontSize: 32,
    marginBottom: spacing.sm,
  },
  warningTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#e67e22',
    marginBottom: spacing.sm,
  },
  warningText: {
    fontSize: 14,
    color: colors.text.secondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  mnemonicContainer: {
    marginBottom: spacing.lg,
  },
  mnemonicTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text.primary,
    marginBottom: spacing.md,
  },
  mnemonicWords: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  mnemonicWord: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background.secondary,
    padding: spacing.sm,
    borderRadius: 8,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border.light,
  },
  mnemonicWordNumber: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text.secondary,
    marginRight: spacing.sm,
    minWidth: 20,
  },
  mnemonicWordText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text.primary,
    flex: 1,
  },
  instructionsContainer: {
    backgroundColor: colors.background.secondary,
    padding: spacing.lg,
    borderRadius: 12,
  },
  instructionsTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text.primary,
    marginBottom: spacing.md,
  },
  instructionText: {
    fontSize: 14,
    color: colors.primary.main,
    textAlign: 'center',
    fontWeight: '600',
  },
  modalIndicator: {
    backgroundColor: colors.primary.main,
    padding: spacing.md,
    alignItems: 'center',
  },
  modalIndicatorText: {
    color: colors.text.onPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  createWalletContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: spacing.xxl,
  },
  createWalletTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.text.primary,
    marginBottom: spacing.lg,
    textAlign: 'center',
  },
  createWalletText: {
    fontSize: 16,
    color: colors.text.secondary,
    textAlign: 'center',
    lineHeight: 24,
    marginBottom: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  createButton: {
    backgroundColor: colors.primary.main,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    borderRadius: 25,
  },
  createButtonDisabled: {
    backgroundColor: colors.border.medium,
    opacity: 0.6,
  },
  createButtonText: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.text.onPrimary,
  },
  modalBottomButtons: {
    flexDirection: 'row',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border.light,
  },
  secondaryModalButton: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: colors.border.medium,
  },
  primaryModalButton: {
    backgroundColor: colors.primary.main,
  },
  secondaryModalButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text.primary,
  },
  primaryModalButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text.onPrimary,
  },
  // Novos estilos para botões mais suaves
  modalButtonContainer: {
    marginTop: spacing.xl,
    marginBottom: spacing.lg,
  },
  modalButton: {
    backgroundColor: colors.primary.main,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.xl,
    borderRadius: 25,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text.onPrimary,
  },
  cancelButton: {
    alignItems: 'center',
    paddingVertical: spacing.md,
    marginTop: spacing.sm,
  },
  cancelButtonText: {
    fontSize: 16,
    fontWeight: '500',
    color: colors.text.secondary,
  },
  instructionContainer: {
    backgroundColor: colors.background.secondary,
    padding: spacing.md,
    borderRadius: 12,
    marginTop: spacing.lg,
    borderWidth: 1,
    borderColor: colors.primary.main,
  },
});
