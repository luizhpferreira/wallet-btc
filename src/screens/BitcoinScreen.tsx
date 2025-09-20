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
  const [allWallets, setAllWallets] = useState<any[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  const [newWallet, setNewWallet] = useState<any>(null);
  const [showMnemonic, setShowMnemonic] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const deviceInfo = useDeviceInfo();

  useEffect(() => {
    checkWallet();
    loadAllWallets();
  }, []);

  const loadAllWallets = async () => {
    try {
      const wallets = await multiWalletService.loadWallets();
      setAllWallets(wallets);
    } catch (error) {
      console.error('❌ [DEBUG] loadAllWallets - Erro ao carregar carteiras:', error);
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
      // Migrar carteira atual se necessário
      await multiWalletService.migrateCurrentWallet();
      
      // Obter carteira ativa
      const activeWallet = await multiWalletService.getActiveWallet();
      
      if (activeWallet) {
        setHasWallet(true);
        
        // Carregar carteira do BitcoinService (sem regenerar)
        try {
          const loadedWallet = await bitcoinService.instance.loadWallet();
          if (loadedWallet) {
            setWallet(loadedWallet);
            await checkBackendAndLoadBalance(loadedWallet);
            await loadTransactions(loadedWallet);
          }
        } catch (error) {
          console.error('Erro ao carregar carteira:', error);
          // Se não conseguir carregar, assumir que não há carteira
          setHasWallet(false);
          setWallet(null);
        }
      } else {
        setHasWallet(false);
        setWallet(null);
      }
    } catch (error) {
      console.error('Erro ao verificar carteira:', error);
      // Se houver erro, assumir que não há carteira
      setHasWallet(false);
      setWallet(null);
    } finally {
      setIsChecking(false);
      setIsLoading(false);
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
      
      const transactions = await bitcoinService.instance.getTransactions(walletAddress);
      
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
      Alert.alert('Copiado', 'Conteúdo copiado para a área de transferência');
    } catch (e) {}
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
    const now = Date.now();
    const diff = now - timestamp;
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
      // Definir como carteira ativa
      await multiWalletService.setActiveWallet(walletId);
      
      // Recarregar carteira ativa
      await checkWallet();
      await loadAllWallets();
    } catch (error) {
      console.error('Erro ao selecionar carteira:', error);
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
        Alert.alert('Erro', 'Carteira não encontrada');
        return;
      }

      // Salvar nova carteira no sistema de múltiplas carteiras
      const walletInfo = {
        id: multiWalletService.generateWalletId(),
        name: `Carteira ${allWallets.length + 1}`,
        address: newWallet.addresses?.bech32 || newWallet.addresses?.p2pkh || 'N/A',
        balance: 0,
        isActive: true,
        createdAt: new Date().toISOString(),
        mnemonic: newWallet.mnemonic || ''
      };

      await multiWalletService.addWallet(walletInfo);

      // Recarregar carteiras
      await loadAllWallets();
      await checkWallet();

      // Fechar modal
      setShowMnemonic(false);
      setNewWallet(null);

    } catch (error) {
      console.error('❌ [DEBUG] handleConfirmMnemonic - Erro ao salvar nova carteira:', error);
      Alert.alert('Erro', 'Não foi possível salvar a nova carteira.');
    }
  };

  const handleBackupNow = async () => {
    try {
      if (!newWallet?.mnemonic) {
        Alert.alert('Erro', 'Palavras-chave não encontradas');
        return;
      }

      // Ir direto para o compartilhamento
      await shareBackup();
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

        {/* Modal de Mnemônico */}
        {showMnemonic && newWallet && (
          <Modal
            visible={showMnemonic}
            animationType="slide"
            presentationStyle="fullScreen"
            transparent={false}
            onRequestClose={() => setShowMnemonic(false)}
          >
            <SafeAreaView style={styles.modalContainer}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Sua Carteira</Text>
              </View>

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
                    {newWallet.mnemonic.split(' ').map((word: string, index: number) => (
                      <View key={index} style={styles.mnemonicWord}>
                        <Text style={styles.mnemonicWordNumber}>{index + 1}</Text>
                        <Text style={styles.mnemonicWordText}>{word}</Text>
                      </View>
                    ))}
                  </View>
                </View>

                {/* Botões */}
                <View style={styles.modalButtonContainer}>
                  <TouchableOpacity
                    style={styles.modalButton}
                    onPress={handleBackupNow}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.modalButtonText}>Fazer Backup</Text>
                  </TouchableOpacity>
                  
                  <TouchableOpacity
                    style={styles.modalButton}
                    onPress={handleConfirmMnemonic}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.modalButtonText}>Continuar</Text>
                  </TouchableOpacity>
                </View>
                
                {/* Botão Cancelar */}
                <TouchableOpacity
                  style={styles.cancelButton}
                  onPress={() => setShowMnemonic(false)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.cancelButtonText}>Cancelar</Text>
                </TouchableOpacity>
              </ScrollView>
            </SafeAreaView>
          </Modal>
        )}


      </View>
    );
  }

  // Se há carteira, mostrar a interface da carteira
  if (!wallet) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>Carteira não encontrada</Text>
          <TouchableOpacity
            style={styles.errorButton}
            onPress={() => navigation.navigate('Bitcoin')}
          >
            <Text style={styles.errorButtonText}>Voltar</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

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
      {/* Header com seletor de carteiras */}
      <View style={dynamicStyles.topHeader}>
        <TouchableOpacity
          style={styles.headerButton}
          onPress={handleCreateWallet}
        >
          <Ionicons name="add-outline" size={24} color={colors.text.primary} />
        </TouchableOpacity>
        <View style={styles.headerContent}>
          <Text style={dynamicStyles.title}>
            Carteira Bitcoin
          </Text>
        </View>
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
                <Text style={styles.walletBalanceAmount}>
                  {formatBalance()}
                </Text>
                <Text style={styles.walletBalanceUnit}>
                  {balanceUnit === 'sats' ? 'sats' : 'BTC'}
                </Text>
              </View>

              {balance === 0 && (
                <Text style={styles.walletEmptyText}>
                  Carteira vazia
                </Text>
              )}
            </TouchableOpacity>
          ))}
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
                <TouchableOpacity key={tx.id} style={styles.transactionItem} onPress={() => setSelectedTx(tx)}>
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

      {/* Botões de ação fixos - só aparecem quando há carteira ativa */}
      {wallet && (
        <View style={styles.bottomActionButtons}>
          <TouchableOpacity style={styles.actionButton} onPress={handleReceive}>
            <View style={[styles.actionIcon, { backgroundColor: '#51cf66' }]}>
              <Text style={styles.actionIconText}>←</Text>
            </View>
            <Text style={styles.actionText}>Receber</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.actionButton} onPress={handleSend}>
            <View style={[styles.actionIcon, { backgroundColor: '#ff6b6b' }]}>
              <Text style={styles.actionIconText}>→</Text>
            </View>
            <Text style={styles.actionText}>Enviar</Text>
          </TouchableOpacity>
        </View>
      )}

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
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>De</Text>
                  <View style={styles.detailValueContainer}>
                    <Text style={styles.detailValueFull}>
                      {txDetails?.fromAddress || 'Desconhecido'}
                    </Text>
                    {txDetails?.fromAddress ? (
                      <TouchableOpacity onPress={() => handleCopy(txDetails.fromAddress!)} style={styles.copyBtn}>
                        <Text style={styles.copyBtnText}>Copiar</Text>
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
                        <Text style={styles.copyBtnText}>Copiar</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>

                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>TXID</Text>
                  <View style={styles.detailValueContainer}>
                    <Text style={styles.detailValueFull}>
                      {selectedTx?.txid}
                    </Text>
                    {selectedTx?.txid ? (
                      <TouchableOpacity onPress={() => handleCopy(selectedTx.txid)} style={styles.copyBtn}>
                        <Text style={styles.copyBtnText}>Copiar</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>

                <TouchableOpacity style={styles.mempoolButton} onPress={() => selectedTx && openInMempool(selectedTx.txid)}>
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
  walletEmptyText: {
    fontSize: 14,
    color: colors.text.secondary,
    textAlign: 'center',
    fontStyle: 'italic',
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
  bottomActionButtons: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    paddingBottom: spacing.xl,
    backgroundColor: 'transparent',
  },
  actionButton: {
    alignItems: 'center',
    padding: spacing.sm,
    minWidth: 80,
  },
  actionIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
  },
  actionIconText: {
    fontSize: 24,
    color: colors.text.onPrimary,
    fontWeight: '600',
  },
  actionText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.text.primary,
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
    gap: spacing.xs,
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
    lineHeight: 16,
  },
  copyBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.background.tertiary,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border.light,
    alignSelf: 'flex-start',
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
  },
  // Estilos do modal de criação
  modalContent: {
    flex: 1,
    padding: spacing.lg,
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
    color: colors.text.secondary,
    marginBottom: spacing.sm,
    lineHeight: 20,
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
});
