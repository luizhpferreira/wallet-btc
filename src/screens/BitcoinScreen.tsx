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
        await checkWallet();
        await loadAllWallets();
      } catch (error) {
        console.error('❌ Erro ao inicializar aplicação:', error);
      }
    };
    
    initializeApp();
  }, []);

  const loadAllWallets = async () => {
    try {
      setLoadingWallets(true);
      const wallets = await multiWalletService.loadWallets();
      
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
      
      // Carregar saldos em paralelo (otimizado - sem restaurar carteiras)
      const loadWalletBalance = async (walletItem: any, index: number) => {
        try {
          // Usar endereço já salvo (mais rápido)
          const walletAddress = walletItem.address;
          if (walletAddress) {
            const balanceData = await bitcoinService.instance.getAddressBalance(walletAddress, true); // Force refresh
            const balanceInBTC = balanceData.balance / 100000000;
            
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
          
          // Se não tem endereço, definir como 0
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
          console.error(`❌ Erro ao carregar saldo para ${walletItem.name}:`, error);
          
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
      
    } catch (error) {
      console.error('❌ Erro ao carregar carteiras:', error);
    } finally {
      setLoadingWallets(false);
    }
  };


  const checkWallet = async () => {
    try {
      // Migrar carteira atual se necessário
      await multiWalletService.migrateCurrentWallet();
      
      // Obter carteira ativa
      const activeWallet = await multiWalletService.getActiveWallet();
      
      if (activeWallet) {
        setHasWallet(true);
        
        // Reconfigurar bitcoinService com o mnemônico da carteira ativa
        try {
          const mnemonic = await multiWalletService.loadWalletMnemonic(activeWallet.id);
          
          if (mnemonic) {
            const loadedWallet = await bitcoinService.instance.restoreWallet(mnemonic);
            
            if (loadedWallet) {
              setWallet(loadedWallet);
              await checkBackendAndLoadBalance(loadedWallet);
            }
          } else {
            setHasWallet(false);
            setWallet(null);
          }
        } catch (error) {
          console.error('❌ Erro ao reconfigurar carteira:', error);
          setHasWallet(false);
          setWallet(null);
        }
      } else {
        setHasWallet(false);
        setWallet(null);
      }
    } catch (error) {
      console.error('❌ Erro ao verificar carteira:', error);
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
      // Atualizar saldo
      if (wallet) {
        await checkBackendAndLoadBalance(wallet);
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
        const addressBalance = await bitcoinService.instance.getAddressBalance(walletAddress, true);
        const balanceInBTC = addressBalance.balance / 100000000;
        setBalance(balanceInBTC);
      } else {
      }
    } catch (error) {
      console.error('❌ Erro ao carregar saldo do backend:', error);
    }
  };




  const handleSend = () => {
    navigation.navigate('SendBitcoin', { wallet });
  };

  const handleReceive = () => {
    navigation.navigate('ReceiveBitcoin', { wallet });
  };


  const toggleBalanceUnit = () => {
    setBalanceUnit(prev => prev === 'sats' ? 'BTC' : 'sats');
  };

  const formatBalance = () => {
    if (balanceUnit === 'sats') {
      return bitcoinService.instance.formatSatoshis(Math.round(balance * 100000000));
    } else {
      return `${balance.toFixed(8)} BTC`;
    }
  };


  const handleBitcoinPreferences = () => {
    navigation.navigate('BitcoinPreferences');
  };

  const handleSelectWallet = async (walletId: string) => {
    try {
      // Definir como carteira ativa PRIMEIRO
      await multiWalletService.setActiveWallet(walletId);
      
      // Buscar carteira diretamente do serviço (mais rápido)
      const walletInfo = await multiWalletService.getWalletById(walletId);
      
      if (!walletInfo) {
        Alert.alert('Erro', 'Carteira não encontrada no sistema');
        return;
      }
      
      // Atualizar apenas o estado isActive (sem recarregar saldos)
      setAllWallets(prev => prev.map(w => ({
        ...w,
        isActive: w.id === walletId
      })));
      
      // Navegar para a tela de detalhes
      navigation.navigate('WalletDetail', {
        walletId: walletId,
        walletInfo: walletInfo
      });
      
    } catch (error) {
      console.error('❌ Erro ao selecionar carteira:', error);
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
      setNewWallet(wallet);
      setShowMnemonic(true);
    } catch (error) {
      console.error('❌ Erro ao gerar carteira:', error);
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

      // Gerar nome único para a nova carteira
      const uniqueName = await multiWalletService.generateUniqueWalletName();
      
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

      await multiWalletService.addWallet(walletInfo);

      // Fechar modal primeiro para evitar flash
      setShowMnemonic(false);
      setNewWallet(null);
      
      // Definir estados diretamente para garantir que a interface seja atualizada
      setHasWallet(true);
      setWallet(newWallet);
      
      // Recarregar carteiras após definir os estados
      await loadAllWallets();
      
      // Carregar saldo
      await checkBackendAndLoadBalance(newWallet);

    } catch (error) {
      console.error('❌ Erro ao salvar nova carteira:', error);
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
      // Tentar carregar o mnemônico diretamente do multiWalletService
      const directMnemonic = await multiWalletService.loadWalletMnemonic(walletToBackup.id);
      
      const mnemonic = directMnemonic || walletToBackup.mnemonic;
      
      if (!mnemonic) {
        Alert.alert('Erro', `Palavras-chave da ${walletToBackup.name} não encontradas`);
        return;
      }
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
              console.error('❌ Erro ao deletar carteira:', error);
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
                      handleBackupNow();
                    }}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.modalButtonText}>Fazer Backup</Text>
                  </TouchableOpacity>
                  
                  <TouchableOpacity
                    style={styles.modalButton}
                    onPress={() => {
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


      </ScrollView>



      {/* Modal de Nova Carteira - Global */}
      {showMnemonic && (
        <Modal
          visible={showMnemonic}
          animationType="slide"
          presentationStyle="fullScreen"
          transparent={false}
            onRequestClose={() => {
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
                    handleBackupNow();
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={styles.modalButtonText}>Fazer Backup</Text>
                </TouchableOpacity>
                
                <TouchableOpacity
                  style={styles.modalButton}
                  onPress={() => {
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
