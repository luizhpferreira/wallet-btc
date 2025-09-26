import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  RefreshControl,
  SafeAreaView,
  Modal,
  Linking,
  ActivityIndicator,
} from 'react-native';
import { colors, spacing } from '../theme';
import { bitcoinService } from '../services/bitcoinService';
import { multiWalletService } from '../services/multiWalletService';
import { Ionicons } from '@expo/vector-icons';
import { useDeviceInfo } from '../hooks/useDeviceInfo';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system';

interface WalletDetailScreenProps {
  navigation: any;
  route: any;
}

export const WalletDetailScreen: React.FC<WalletDetailScreenProps> = ({ navigation, route }) => {
  const [wallet, setWallet] = useState<any>(null);
  const [balance, setBalance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [backendAvailable, setBackendAvailable] = useState(false);
  const [balanceUnit, setBalanceUnit] = useState<'sats' | 'BTC'>('sats');
  const [transactions, setTransactions] = useState<any[]>([]);
  const [loadingTransactions, setLoadingTransactions] = useState(false);
  const [showAllTransactions, setShowAllTransactions] = useState(false);
  const [selectedTx, setSelectedTx] = useState<any | null>(null);
  const [txDetails, setTxDetails] = useState<{ fromAddress?: string; toAddress?: string } | null>(null);
  const [loadingTxDetails, setLoadingTxDetails] = useState(false);
  const deviceInfo = useDeviceInfo();

  const walletId = route?.params?.walletId;
  const walletInfo = route?.params?.walletInfo;

  useEffect(() => {
    if (walletId && walletInfo) {
      loadWalletDetails();
    } else {
      Alert.alert('Erro', 'Informações da carteira não encontradas');
      navigation.goBack();
    }
  }, [walletId, walletInfo]);

  const loadWalletDetails = async () => {
    try {
      setIsLoading(true);
      console.log('🔍 [DEBUG] loadWalletDetails - Iniciando carregamento da carteira:', walletId);
      
      // Limpeza forçada completa do estado
      bitcoinService.instance.forceClearAll();
      
      // Aguardar um pouco para garantir que a limpeza seja processada
      await new Promise(resolve => setTimeout(resolve, 100));
      
      // Carregar mnemônico da carteira
      const mnemonic = await multiWalletService.loadWalletMnemonic(walletId);
      console.log('🔍 [DEBUG] loadWalletDetails - Mnemônico carregado:', !!mnemonic);
      
      if (!mnemonic) {
        console.error('❌ [DEBUG] loadWalletDetails - Mnemônico não encontrado');
        Alert.alert('Erro', 'Mnemônico da carteira não encontrado');
        navigation.goBack();
        return;
      }

      // Restaurar carteira no bitcoinService
      console.log('🔍 [DEBUG] loadWalletDetails - Restaurando carteira...');
      const restoredWallet = await bitcoinService.instance.restoreWallet(mnemonic, walletId);
      console.log('🔍 [DEBUG] loadWalletDetails - Carteira restaurada:', !!restoredWallet);
      
      if (!restoredWallet) {
        console.error('❌ [DEBUG] loadWalletDetails - Falha ao restaurar carteira');
        Alert.alert('Erro', 'Não foi possível carregar a carteira');
        navigation.goBack();
        return;
      }

      setWallet(restoredWallet);
      console.log('🔍 [DEBUG] loadWalletDetails - Carteira definida no estado');
      
      // Carregar saldo e transações usando o endereço específico da carteira
      const walletAddress = restoredWallet.addresses.bech32 || restoredWallet.addresses.p2pkh || restoredWallet.addresses.p2sh;
      console.log('🔍 [DEBUG] loadWalletDetails - Endereço da carteira:', walletAddress);
      
      if (walletAddress) {
        console.log('🔍 [DEBUG] loadWalletDetails - Carregando saldo e transações...');
        await Promise.all([
          checkBackendAndLoadBalanceForAddress(walletAddress),
          loadTransactionsForAddress(walletAddress)
        ]);
        console.log('✅ [DEBUG] loadWalletDetails - Carregamento concluído');
      } else {
        console.warn('⚠️ [DEBUG] loadWalletDetails - Nenhum endereço encontrado');
      }
    } catch (error) {
      console.error('❌ [DEBUG] loadWalletDetails - Erro ao carregar detalhes da carteira:', error);
      Alert.alert('Erro', 'Falha ao carregar detalhes da carteira');
      navigation.goBack();
    } finally {
      setIsLoading(false);
    }
  };

  const checkBackendAndLoadBalanceForAddress = async (walletAddress: string) => {
    try {
      console.log('🔍 [DEBUG] checkBackendAndLoadBalanceForAddress - Verificando backend...');
      const isAvailable = await bitcoinService.instance.isBackendAvailable();
      setBackendAvailable(isAvailable);
      console.log('🔍 [DEBUG] checkBackendAndLoadBalanceForAddress - Backend disponível:', isAvailable);
      
      if (isAvailable && walletAddress) {
        console.log('🔍 [DEBUG] checkBackendAndLoadBalanceForAddress - Carregando saldo...');
        const addressBalance = await bitcoinService.instance.getAddressBalance(walletAddress);
        const balanceInBTC = addressBalance.balance / 100000000;
        setBalance(balanceInBTC);
        console.log('🔍 [DEBUG] checkBackendAndLoadBalanceForAddress - Saldo carregado:', balanceInBTC);
      }
    } catch (error) {
      console.error('❌ [DEBUG] checkBackendAndLoadBalanceForAddress - Erro ao carregar saldo do backend:', error);
      // Não mostrar erro aqui, apenas continuar sem saldo
    }
  };

  const loadTransactionsForAddress = async (walletAddress: string) => {
    if (!walletAddress) return;
    
    setLoadingTransactions(true);
    try {
      console.log('🔍 [DEBUG] loadTransactionsForAddress - Carregando transações...');
      const transactions = await bitcoinService.instance.getTransactions(walletAddress);
      setTransactions(transactions);
      console.log('🔍 [DEBUG] loadTransactionsForAddress - Transações carregadas:', transactions.length);
    } catch (error) {
      console.error('❌ [DEBUG] loadTransactionsForAddress - Erro ao carregar transações:', error);
      setTransactions([]);
    } finally {
      setLoadingTransactions(false);
    }
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      if (wallet) {
        const walletAddress = wallet.addresses.bech32 || wallet.addresses.p2pkh || wallet.addresses.p2sh;
        if (walletAddress) {
          await Promise.all([
            checkBackendAndLoadBalanceForAddress(walletAddress),
            loadTransactionsForAddress(walletAddress)
          ]);
        }
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleSend = () => {
    navigation.navigate('SendBitcoin', { wallet });
  };

  const handleReceive = () => {
    navigation.navigate('ReceiveBitcoin', { wallet });
  };

  const handleWalletMenuPress = () => {
    navigation.navigate('WalletSettings', {
      walletId: walletId,
      walletInfo: walletInfo
    });
  };

  useEffect(() => {
    const fetchTxDetails = async () => {
      if (!selectedTx) {
        console.log('🔍 [TX DETAILS] Nenhuma transação selecionada');
        setTxDetails(null);
        return;
      }
      try {
        console.log('🔍 [TX DETAILS] Carregando detalhes para TXID:', selectedTx.txid);
        setLoadingTxDetails(true);
        const resp = await fetch(`https://mempool.space/api/tx/${selectedTx.txid}`);
        if (!resp.ok) throw new Error('Falha ao carregar detalhes da transação');
        const data = await resp.json();

        console.log('🔍 [TX DETAILS] Dados recebidos da API:', {
          vin: data.vin?.length,
          vout: data.vout?.length,
          txType: selectedTx.type
        });

        const firstInput = data.vin?.[0];
        const firstOutput = data.vout?.[0];

        const walletAddress = wallet?.addresses?.bech32 || wallet?.addresses?.p2pkh || wallet?.addresses?.p2sh;
        console.log('🔍 [TX DETAILS] Endereço da carteira:', walletAddress);

        let fromAddress: string | undefined = firstInput?.prevout?.scriptpubkey_address;
        let toAddress: string | undefined = firstOutput?.scriptpubkey_address;

        console.log('🔍 [TX DETAILS] Endereços iniciais:', { fromAddress, toAddress });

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

        console.log('🔍 [TX DETAILS] Endereços finais:', { fromAddress, toAddress });
        setTxDetails({ fromAddress, toAddress });
      } catch (e) {
        console.error('❌ [TX DETAILS] Erro ao carregar detalhes:', e);
        setTxDetails(null);
      } finally {
        setLoadingTxDetails(false);
      }
    };

    fetchTxDetails();
  }, [selectedTx]);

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

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <Text style={styles.loadingText}>Carregando carteira...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!wallet) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>Carteira não encontrada</Text>
          <TouchableOpacity
            style={styles.errorButton}
            onPress={() => navigation.goBack()}
          >
            <Text style={styles.errorButtonText}>Voltar</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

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
  });

  return (
    <SafeAreaView style={styles.container}>
      <View style={dynamicStyles.topHeader}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="arrow-back" size={24} color={colors.text.primary} />
        </TouchableOpacity>
        <View style={styles.headerContent}>
          <Text style={dynamicStyles.title}>{walletInfo?.name || 'Carteira'}</Text>
        </View>
        <TouchableOpacity
          style={styles.menuButton}
          onPress={handleWalletMenuPress}
        >
          <Ionicons name="ellipsis-vertical" size={24} color={colors.text.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />
        }
      >
        <View style={styles.balanceCard}>
          <Text style={styles.balanceLabel}>Saldo Total</Text>
          <View style={styles.balanceRow}>
            <Text style={styles.balanceAmount}>
              {formatBalance()}
            </Text>
            <TouchableOpacity style={styles.unitToggle} onPress={toggleBalanceUnit}>
              <Text style={styles.unitToggleText}>⇅</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.balanceSubtext}>
            {balance === 0 ? 'Carteira vazia - Receba seu primeiro Bitcoin!' : 'Puxe para baixo para atualizar'}
          </Text>
        </View>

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
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.text.primary,
    marginRight: spacing.xs,
  },
  menuButton: {
    padding: spacing.sm,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.background.primary,
  },
  loadingText: {
    fontSize: 18,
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
    paddingBottom: 120,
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
  modalContent: {
    backgroundColor: colors.background.secondary,
    borderRadius: 12,
    padding: spacing.lg,
    width: '100%',
    maxWidth: 480,
    borderWidth: 1,
    borderColor: colors.border.light,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text.primary,
    marginBottom: spacing.md,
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
});
