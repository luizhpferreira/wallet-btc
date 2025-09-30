// src/services/electrumService.ts

import axios, { AxiosInstance } from 'axios';

export interface ElectrumUTXO {
  tx_hash: string;
  tx_pos: number;
  value: number;
  height: number;
}

export interface ElectrumTransaction {
  tx_hash: string;
  height: number;
  fee: number;
}

export interface ElectrumFees {
  fastest: number;
  half_hour: number;
  hour: number;
  economy: number;
  minimum: number;
}

export interface ElectrumServer {
  host: string;
  port: number;
  ssl: boolean;
  name: string;
  priority: number;
}

export class ElectrumService {
  private servers: ElectrumServer[] = [
    { host: 'electrum1.bluewallet.io', port: 50001, ssl: false, name: 'BlueWallet 1', priority: 1 },
    { host: 'electrum2.bluewallet.io', port: 50001, ssl: false, name: 'BlueWallet 2', priority: 2 },
    { host: 'electrum3.bluewallet.io', port: 50001, ssl: false, name: 'BlueWallet 3', priority: 3 },
    { host: 'electrum.blockstream.info', port: 50002, ssl: true, name: 'Blockstream', priority: 4 },
    { host: 'electrum.emzy.de', port: 50002, ssl: true, name: 'Emzy', priority: 5 }
  ];

  private currentServer: ElectrumServer | null = null;
  private requestId = 0;

  constructor() {
    // Ordenar servidores por prioridade
    this.servers.sort((a, b) => a.priority - b.priority);
  }

  /**
   * Conecta ao melhor servidor disponível
   */
  private async connectToBestServer(): Promise<ElectrumServer> {
    for (const server of this.servers) {
      try {
        console.log(`🔍 [Electrum] Tentando conectar ao servidor: ${server.name}`);
        await this.pingServer(server);
        console.log(`✅ [Electrum] Conectado ao servidor: ${server.name}`);
        this.currentServer = server;
        return server;
      } catch (error) {
        console.log(`❌ [Electrum] Falha ao conectar ao servidor: ${server.name}`);
        continue;
      }
    }
    
    throw new Error('Nenhum servidor Electrum disponível');
  }

  /**
   * Testa conectividade com um servidor
   */
  private async pingServer(server: ElectrumServer): Promise<boolean> {
    try {
      const protocol = server.ssl ? 'https' : 'http';
      const url = `${protocol}://${server.host}:${server.port}`;
      
      const response = await axios.post(url, {
        id: this.getRequestId(),
        method: 'server.ping',
        params: []
      }, {
        timeout: 5000,
        headers: {
          'Content-Type': 'application/json'
        }
      });

      return response.status === 200;
    } catch (error) {
      return false;
    }
  }

  /**
   * Faz uma requisição RPC para o servidor Electrum
   */
  private async makeRequest(method: string, params: any[] = []): Promise<any> {
    if (!this.currentServer) {
      await this.connectToBestServer();
    }

    const protocol = this.currentServer!.ssl ? 'https' : 'http';
    const url = `${protocol}://${this.currentServer!.host}:${this.currentServer!.port}`;

    try {
      const response = await axios.post(url, {
        id: this.getRequestId(),
        method,
        params
      }, {
        timeout: 10000,
        headers: {
          'Content-Type': 'application/json'
        }
      });

      if (response.data.error) {
        throw new Error(response.data.error.message || 'Erro do servidor Electrum');
      }

      return response.data.result;
    } catch (error) {
      console.error(`❌ [Electrum] Erro na requisição ${method}:`, error);
      // Tentar reconectar a outro servidor
      this.currentServer = null;
      throw error;
    }
  }

  /**
   * Gera ID único para requisições
   */
  private getRequestId(): number {
    return ++this.requestId;
  }

  /**
   * Obtém o saldo de um endereço
   */
  async getBalance(address: string): Promise<{ confirmed: number; unconfirmed: number }> {
    try {
      console.log('🔍 [Electrum] Buscando saldo para:', address);
      const result = await this.makeRequest('blockchain.scripthash.get_balance', [
        this.addressToScriptHash(address)
      ]);
      
      const balance = {
        confirmed: result.confirmed || 0,
        unconfirmed: result.unconfirmed || 0
      };

      console.log('✅ [Electrum] Saldo obtido:', balance);
      return balance;
    } catch (error: any) {
      console.error('❌ [Electrum] Erro ao buscar saldo:', error);
      throw new Error('Falha ao obter saldo do Electrum');
    }
  }

  /**
   * Obtém UTXOs de um endereço
   */
  async getUTXOs(address: string): Promise<ElectrumUTXO[]> {
    try {
      console.log('🔍 [Electrum] Buscando UTXOs para:', address);
      const result = await this.makeRequest('blockchain.scripthash.listunspent', [
        this.addressToScriptHash(address)
      ]);
      
      const utxos: ElectrumUTXO[] = result.map((utxo: any) => ({
        tx_hash: utxo.tx_hash,
        tx_pos: utxo.tx_pos,
        value: utxo.value,
        height: utxo.height
      }));

      console.log('✅ [Electrum] UTXOs obtidos:', utxos.length);
      return utxos;
    } catch (error: any) {
      console.error('❌ [Electrum] Erro ao buscar UTXOs:', error);
      throw new Error('Falha ao obter UTXOs do Electrum');
    }
  }

  /**
   * Obtém transações de um endereço
   */
  async getTransactions(address: string, limit: number = 50): Promise<ElectrumTransaction[]> {
    try {
      console.log('🔍 [Electrum] Buscando transações para:', address);
      const result = await this.makeRequest('blockchain.scripthash.get_history', [
        this.addressToScriptHash(address)
      ]);
      
      const transactions: ElectrumTransaction[] = result
        .slice(0, limit)
        .map((tx: any) => ({
          tx_hash: tx.tx_hash,
          height: tx.height,
          fee: tx.fee || 0
        }));

      console.log('✅ [Electrum] Transações obtidas:', transactions.length);
      return transactions;
    } catch (error: any) {
      console.error('❌ [Electrum] Erro ao buscar transações:', error);
      throw new Error('Falha ao obter transações do Electrum');
    }
  }

  /**
   * Obtém taxas recomendadas
   */
  async getFees(): Promise<ElectrumFees> {
    try {
      console.log('🔍 [Electrum] Buscando taxas...');
      const result = await this.makeRequest('blockchain.estimatefee', [1, 2, 3, 6, 12]);
      
      const fees: ElectrumFees = {
        fastest: Math.ceil(result[0] * 100000000), // Converter para sat/vB
        half_hour: Math.ceil(result[1] * 100000000),
        hour: Math.ceil(result[2] * 100000000),
        economy: Math.ceil(result[3] * 100000000),
        minimum: Math.ceil(result[4] * 100000000)
      };

      console.log('✅ [Electrum] Taxas obtidas:', fees);
      return fees;
    } catch (error: any) {
      console.error('❌ [Electrum] Erro ao buscar taxas:', error);
      throw new Error('Falha ao obter taxas do Electrum');
    }
  }

  /**
   * Transmite uma transação para a rede
   */
  async broadcastTransaction(rawTransaction: string): Promise<string> {
    try {
      console.log('📡 [Electrum] Transmitindo transação...');
      const result = await this.makeRequest('blockchain.transaction.broadcast', [rawTransaction]);
      
      console.log('✅ [Electrum] Transação transmitida:', result);
      return result;
    } catch (error: any) {
      console.error('❌ [Electrum] Erro ao transmitir transação:', error);
      throw new Error('Falha ao transmitir transação via Electrum');
    }
  }

  /**
   * Converte endereço Bitcoin para script hash (Electrum)
   */
  private addressToScriptHash(address: string): string {
    // Implementação simplificada - em produção usar biblioteca adequada
    // Para P2PKH: OP_DUP OP_HASH160 <pubKeyHash> OP_EQUALVERIFY OP_CHECKSIG
    // Para P2WPKH: OP_0 <pubKeyHash>
    
    // Esta é uma implementação básica - em produção usar uma biblioteca como bitcoinjs-lib
    const crypto = require('crypto');
    
    if (address.startsWith('1')) {
      // P2PKH
      const decoded = this.base58Decode(address);
      const hash160 = decoded.slice(1, 21); // Remove version byte and checksum
      return crypto.createHash('sha256').update(hash160).digest('hex');
    } else if (address.startsWith('bc1')) {
      // P2WPKH - implementação simplificada
      const decoded = this.bech32Decode(address);
      return crypto.createHash('sha256').update(decoded).digest('hex');
    }
    
    throw new Error('Tipo de endereço não suportado');
  }

  /**
   * Decodifica base58 (implementação básica)
   */
  private base58Decode(address: string): Buffer {
    // Implementação simplificada - usar biblioteca adequada em produção
    const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    let decoded = BigInt(0);
    let multi = BigInt(1);
    
    for (let i = address.length - 1; i >= 0; i--) {
      const char = address[i];
      const index = alphabet.indexOf(char);
      if (index === -1) throw new Error('Caractere inválido');
      decoded += BigInt(index) * multi;
      multi *= BigInt(58);
    }
    
    return Buffer.from(decoded.toString(16), 'hex');
  }

  /**
   * Decodifica bech32 (implementação básica)
   */
  private bech32Decode(address: string): Buffer {
    // Implementação simplificada - usar biblioteca adequada em produção
    const decoded = address.slice(4); // Remove 'bc1q'
    return Buffer.from(decoded, 'hex');
  }

  /**
   * Health check
   */
  async healthCheck(): Promise<boolean> {
    try {
      await this.connectToBestServer();
      return true;
    } catch (error) {
      console.error('❌ [Electrum] Health check failed:', error);
      return false;
    }
  }
}

export const electrumService = new ElectrumService();
