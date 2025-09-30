// src/services/bitcoinApiService.ts

import { bitcoinDataService, UnifiedBalance, UnifiedUTXO, UnifiedTransaction, UnifiedFees } from './bitcoinDataService';

// Interfaces mantidas para compatibilidade
export interface FeeResponse {
  fastest_fee: number;
  half_hour_fee: number;
  hour_fee: number;
  economy_fee: number;
  minimum_fee: number;
}

export interface UTXO {
  txid: string;
  vout: number;
  value: number;
  script_pub_key: string;
  address: string;
  confirmations: number;
}

export interface UTXOResponse {
  utxos: UTXO[];
  total: number;
}

export interface BalanceResponse {
  address: string;
  balance: number;
  unconfirmed: number;
  total_received: number;
  total_sent: number;
  tx_count: number;
}

export interface Transaction {
  txid: string;
  block_height: number;
  time: string;
  value: number;
  fee: number;
  confirmations: number;
}

export interface TransactionsResponse {
  transactions: Transaction[];
  total: number;
}

export interface AddressValidationRequest {
  address: string;
}

export interface AddressValidationResponse {
  address: string;
  valid: boolean;
  type?: string;
  network?: string;
  error?: string;
}

export interface FeeEstimateRequest {
  inputs: number;
  outputs: number;
  fee_rate?: number;
}

export interface FeeEstimateResponse {
  estimated_fee: number;
  fee_rate: number;
  size: number;
}

export interface BroadcastRequest {
  raw_transaction: string;
}

export interface BroadcastResponse {
  txid: string;
  success: boolean;
  message?: string;
}

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data?: T;
  error?: string;
}

class BitcoinApiService {
  /**
   * Obtém as taxas atuais da rede Bitcoin
   */
  async getFees(): Promise<FeeResponse> {
    try {
      console.log('🔍 [BitcoinApiService] Obtendo taxas...');
      const fees = await bitcoinDataService.getFees();
      
      const response: FeeResponse = {
        fastest_fee: fees.fastest_fee,
        half_hour_fee: fees.half_hour_fee,
        hour_fee: fees.hour_fee,
        economy_fee: fees.economy_fee,
        minimum_fee: fees.minimum_fee
      };

      console.log('✅ [BitcoinApiService] Taxas obtidas:', response);
      return response;
    } catch (error: any) {
      console.error('❌ [BitcoinApiService] Erro ao obter taxas:', error);
      throw new Error('Falha ao obter taxas da rede');
    }
  }

  /**
   * Obtém taxas recomendadas (alias para getFees)
   */
  async getRecommendedFees(): Promise<FeeResponse> {
    return this.getFees();
  }

  /**
   * Obtém UTXOs de um endereço
   */
  async getUTXOs(address: string): Promise<UTXOResponse> {
    try {
      console.log('🔍 [BitcoinApiService] Buscando UTXOs para:', address);
      const utxos = await bitcoinDataService.getUTXOs(address);
      
      const response: UTXOResponse = {
        utxos: utxos.map(utxo => ({
          txid: utxo.txid,
          vout: utxo.vout,
          value: utxo.value,
          script_pub_key: utxo.script_pub_key,
          address: utxo.address,
          confirmations: utxo.confirmations
        })),
        total: utxos.length
      };

      console.log('✅ [BitcoinApiService] UTXOs obtidos:', response.total);
      return response;
    } catch (error: any) {
      console.error('❌ [BitcoinApiService] Erro ao buscar UTXOs:', error);
      throw new Error('Falha ao obter UTXOs do endereço');
    }
  }

  /**
   * Obtém o saldo de um endereço
   */
  async getBalance(address: string): Promise<BalanceResponse> {
    try {
      console.log('🔍 [BitcoinApiService] Buscando saldo para:', address);
      const balance = await bitcoinDataService.getBalance(address);
      
      const response: BalanceResponse = {
        address: address,
        balance: balance.total, // Usar saldo total (confirmado + não confirmado)
        unconfirmed: balance.unconfirmed,
        total_received: balance.total_received,
        total_sent: balance.total_received - balance.total, // Estimativa
        tx_count: balance.tx_count
      };

      console.log('✅ [BitcoinApiService] Saldo obtido:', response);
      return response;
    } catch (error: any) {
      console.error('❌ [BitcoinApiService] Erro ao buscar saldo:', error);
      throw new Error('Falha ao obter saldo do endereço');
    }
  }

  /**
   * Obtém transações de um endereço
   */
  async getTransactions(address: string): Promise<TransactionsResponse> {
    try {
      console.log('🔍 [BitcoinApiService] Buscando transações para:', address);
      const transactions = await bitcoinDataService.getTransactions(address);
      
      const response: TransactionsResponse = {
        transactions: transactions.map(tx => ({
          txid: tx.txid,
          block_height: tx.block_height,
          time: tx.time,
          value: tx.value,
          fee: tx.fee,
          confirmations: tx.confirmations
        })),
        total: transactions.length
      };

      console.log('✅ [BitcoinApiService] Transações obtidas:', response.total);
      return response;
    } catch (error: any) {
      console.error('❌ [BitcoinApiService] Erro ao buscar transações:', error);
      throw new Error('Falha ao obter transações do endereço');
    }
  }

  /**
   * Valida um endereço Bitcoin
   */
  async validateAddress(address: string): Promise<AddressValidationResponse> {
    try {
      console.log('🔍 [BitcoinApiService] Validando endereço:', address);
      const isValid = await bitcoinDataService.validateAddress(address);
      
      const response: AddressValidationResponse = {
        address: address,
        valid: isValid,
        type: this.getAddressType(address),
        network: 'mainnet' // Assumindo mainnet por padrão
      };

      console.log('✅ [BitcoinApiService] Endereço validado:', response);
      return response;
    } catch (error: any) {
      console.error('❌ [BitcoinApiService] Erro ao validar endereço:', error);
      return {
        address: address,
        valid: false,
        error: 'Falha ao validar endereço'
      };
    }
  }

  /**
   * Estima a taxa para uma transação
   */
  async estimateFee(inputs: number, outputs: number, feeRate?: number): Promise<FeeEstimateResponse> {
    try {
      console.log('🔍 [BitcoinApiService] Estimando taxa...');
      
      // Obter taxas atuais
      const fees = await this.getFees();
      
      // Usar taxa fornecida ou taxa recomendada
      const rate = feeRate || fees.hour_fee;
      
      // Estimativa básica de tamanho da transação
      const estimatedSize = this.estimateTransactionSize(inputs, outputs);
      const estimatedFee = Math.ceil((estimatedSize * rate) / 1000); // Converter para satoshis
      
      const response: FeeEstimateResponse = {
        estimated_fee: estimatedFee,
        fee_rate: rate,
        size: estimatedSize
      };

      console.log('✅ [BitcoinApiService] Taxa estimada:', response);
      return response;
    } catch (error: any) {
      console.error('❌ [BitcoinApiService] Erro ao estimar taxa:', error);
      throw new Error('Falha ao estimar taxa da transação');
    }
  }

  /**
   * Transmite uma transação raw para a rede Bitcoin
   */
  async broadcastTransaction(rawTransaction: string): Promise<BroadcastResponse> {
    try {
      console.log('📡 [BitcoinApiService] Transmitindo transação...');
      console.log('🔍 Raw transaction length:', rawTransaction.length);
      
      const txid = await bitcoinDataService.broadcastTransaction(rawTransaction);
      
      const response: BroadcastResponse = {
        txid: txid,
        success: true,
        message: 'Transação transmitida com sucesso'
      };

      console.log('✅ [BitcoinApiService] Transação transmitida:', txid);
      return response;
    } catch (error: any) {
      console.error('❌ [BitcoinApiService] Erro ao transmitir transação:', error);
      return {
        txid: '',
        success: false,
        message: 'Falha ao transmitir transação para a rede'
      };
    }
  }

  /**
   * Health check das APIs
   */
  async healthCheck(): Promise<boolean> {
    try {
      const status = await bitcoinDataService.healthCheck();
      const isHealthy = status.mempool;
      
      console.log('🔍 [BitcoinApiService] Health check:', status);
      return isHealthy;
    } catch (error) {
      console.error('❌ [BitcoinApiService] Health check failed:', error);
      return false;
    }
  }

  /**
   * Determina o tipo de endereço
   */
  private getAddressType(address: string): string {
    if (address.startsWith('1')) return 'p2pkh';
    if (address.startsWith('3')) return 'p2sh';
    if (address.startsWith('bc1')) return 'p2wpkh';
    return 'unknown';
  }

  /**
   * Estima o tamanho de uma transação
   */
  private estimateTransactionSize(inputs: number, outputs: number): number {
    // Estimativa básica baseada em inputs e outputs
    const inputSize = 148; // Tamanho médio de um input
    const outputSize = 34; // Tamanho médio de um output
    const overhead = 10; // Overhead da transação
    
    return (inputs * inputSize) + (outputs * outputSize) + overhead;
  }
}

export const bitcoinApiService = new BitcoinApiService();