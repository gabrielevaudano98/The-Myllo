declare module './services/db' {
  import { Client, ClientInfo, Quote } from '../../types';

  export function getClientsWithQuotes(userId: string): Promise<Client[]>;
  export function createClient(client: ClientInfo, userId: string): Promise<any>;
  export function updateClient(client: ClientInfo, userId: string): Promise<any>;
  export function deleteClient(clientId: string, userId: string): Promise<any>;

  export function createQuote(clientId: string, quote: Quote, userId: string): Promise<any>;
  export function updateQuote(quote: Quote, userId: string): Promise<any>;
  export function deleteQuote(quoteId: string, userId: string): Promise<any>;
}