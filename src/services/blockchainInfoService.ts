// src/services/blockchainInfoService.ts

import axios, { AxiosInstance } from 'axios';

export interface BlockchainInfoBalance {
  final_balance: number;
  n_tx: number;
  total_received: number;
}

export interface BlockchainInfoUTXO {
  tx_hash_big_endian: string;
  tx_hash: string;
  tx_output_n: number;
  script: string;
  value: number;
  value_hex: string;
  confirmations: number;
}

export interface BlockchainInfoTransaction {
  hash: string;
  ver: number;
  vin_sz: number;
  vout_sz: number;
  size: number;
  weight: number;
  fee: number;
  relayed_by: string;
  lock_time: number;
  tx_index: number;
  double_spend: boolean;
  time: number;
  block_index: number;
  block_height: number;
  inputs: Array<{
    prev_out: {
      hash: string;
      value: number;
      tx_index: number;
      n: number;
      type: number;
      addr: string;
      script: string;
    };
    script: string;
    witness: string;
    sequence: number;
  }>;
  out: Array<{
    type: number;
    spent: boolean;
    value: number;
    spending_outpoints: Array<{
      tx_index: number;
      n: number;
    }>;
    n: number;
    tx_index: number;
    script: string;
    addr: string;
  }>;
}

export interface BlockchainInfoFees {
  fastestFee: number;
  halfHourFee: number;
  hourFee: number;
  economyFee: number;
  minimumFee: number;
}

export class BlockchainInfoService {
  private api: AxiosInstance;
  private readonly BASE_URL = 'https://blockchain.info';

  constructor() {
    this.api = axios.create({
      baseURL: this.BASE_URL,
      timeout: 10000,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'ChargeWallet/1.0.0'
      }
    });

    // Interceptor para tratar erros
    this.api.interceptors.response.use(
      (response) => response,
      (error) => {
        console.error('Blockchain.info API Error:', error.response?.data || error.message);
        return Promise.reject(error);
      }
    );
  }

  /**
   * Obtém o saldo de um endereço
   */
  async getBalance(address: string): Promise<BlockchainInfoBalance> {
    try {
      console.log('🔍 [Blockchain.info] Buscando saldo para:', address);
      const response = await this.api.get(`/rawaddr/${address}`);
      
      const balance: BlockchainInfoBalance = {
        final_balance: response.data.final_balance,
        n_tx: response.data.n_tx,
        total_received: response.data.total_received
      };

      console.log('✅ [Blockchain.info] Saldo obtido:', balance);
      return balance;
    } catch (error: any) {
      console.error('❌ [Blockchain.info] Erro ao buscar saldo:', error);
      throw new Error('Falha ao obter saldo do blockchain.info');
    }
  }

  /**
   * Obtém UTXOs de um endereço
   */
  async getUTXOs(address: string): Promise<BlockchainInfoUTXO[]> {
    try {
      console.log('🔍 [Blockchain.info] Buscando UTXOs para:', address);
      const response = await this.api.get(`/unspent?active=${address}`);
      
      console.log('✅ [Blockchain.info] UTXOs obtidos:', response.data.unspent_outputs?.length || 0);
      return response.data.unspent_outputs || [];
    } catch (error: any) {
      console.error('❌ [Blockchain.info] Erro ao buscar UTXOs:', error);
      throw new Error('Falha ao obter UTXOs do blockchain.info');
    }
  }

  /**
   * Obtém transações de um endereço
   */
  async getTransactions(address: string, limit: number = 50): Promise<BlockchainInfoTransaction[]> {
    try {
      console.log('🔍 [Blockchain.info] Buscando transações para:', address);
      const response = await this.api.get(`/rawaddr/${address}?limit=${limit}`);
      
      console.log('✅ [Blockchain.info] Transações obtidas:', response.data.txs?.length || 0);
      return response.data.txs || [];
    } catch (error: any) {
      console.error('❌ [Blockchain.info] Erro ao buscar transações:', error);
      throw new Error('Falha ao obter transações do blockchain.info');
    }
  }

  /**
   * Obtém taxas recomendadas
   */
  async getFees(): Promise<BlockchainInfoFees> {
    try {
      console.log('🔍 [Blockchain.info] Buscando taxas...');
      const response = await this.api.get('/q/fees');
      
      const fees: BlockchainInfoFees = {
        fastestFee: response.data.fastestFee || 2,
        halfHourFee: response.data.halfHourFee || 1,
        hourFee: response.data.hourFee || 1,
        economyFee: response.data.economyFee || 1,
        minimumFee: response.data.minimumFee || 1
      };

      console.log('✅ [Blockchain.info] Taxas obtidas:', fees);
      return fees;
    } catch (error: any) {
      console.error('❌ [Blockchain.info] Erro ao buscar taxas:', error);
      throw new Error('Falha ao obter taxas do blockchain.info');
    }
  }

  /**
   * Transmite uma transação para a rede
   */
  async broadcastTransaction(rawTransaction: string): Promise<string> {
    try {
      console.log('📡 [Blockchain.info] Transmitindo transação...');
      const response = await this.api.post('/pushtx', `tx=${rawTransaction}`, {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded'
        }
      });
      
      console.log('✅ [Blockchain.info] Transação transmitida:', response.data);
      return response.data;
    } catch (error: any) {
      console.error('❌ [Blockchain.info] Erro ao transmitir transação:', error);
      throw new Error('Falha ao transmitir transação via blockchain.info');
    }
  }

  /**
   * Valida um endereço Bitcoin
   */
  async validateAddress(address: string): Promise<boolean> {
    try {
      // Blockchain.info não tem endpoint específico para validação
      // Implementar validação local ou usar outro serviço
      return this.isValidBitcoinAddress(address);
    } catch (error: any) {
      console.error('❌ [Blockchain.info] Erro ao validar endereço:', error);
      return false;
    }
  }

  /**
   * Validação básica de endereço Bitcoin
   */
  private isValidBitcoinAddress(address: string): boolean {
    // Validação básica de formato
    const legacyRegex = /^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/;
    const bech32Regex = /^bc1[a-z0-9]{39,59}$/;
    
    return legacyRegex.test(address) || bech32Regex.test(address);
  }

  /**
   * Health check
   */
  async healthCheck(): Promise<boolean> {
    try {
      const response = await this.api.get('/q/getdifficulty');
      return response.status === 200;
    } catch (error) {
      console.error('❌ [Blockchain.info] Health check failed:', error);
      return false;
    }
  }
}

export const blockchainInfoService = new BlockchainInfoService();
