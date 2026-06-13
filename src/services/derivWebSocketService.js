
export class DerivWebSocketService {
  ws = null;

  reqId = 1;
  activeSubscriptions = new Map();

  constructor(url) {
    this.url = url;
  }

  async connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.url);

      this.ws.onopen = () => {
        console.log("WebSocket Connected");
        resolve();
      };

      this.ws.onmessage = (event) => {
        const data = JSON.parse(event.data);
        if (data.req_id && this.activeSubscriptions.has(data.req_id)) {
          const callback = this.activeSubscriptions.get(data.req_id);
          callback(data);
        }
      };

      this.ws.onerror = (error) => {
        console.error("WebSocket Error:", error);
        reject(error);
      };

      this.ws.onclose = () => {
        console.log("WebSocket Disconnected");
        // Implement auto-reconnect logic here
      };
    });
  }

  send(request, callback) {
    const reqId = this.reqId++;
    request.req_id = reqId;
    if (callback) {
      this.activeSubscriptions.set(reqId, callback);
    }
    this.ws?.send(JSON.stringify(request));
    return reqId;
  }

  // Phase 7: Account Management
  getBalance(subscribe = false, callback) {
    this.send({ balance: 1, subscribe: subscribe ? 1 : 0 }, callback);
  }

  getPortfolio(callback) {
    this.send({ portfolio: 1 }, callback);
  }

  // Phase 8: Market Data
  getActiveSymbols(callback) {
    this.send({ active_symbols: 'brief' }, callback);
  }

  subscribeTicks(symbols, callback) {
    this.send({ ticks: symbols, subscribe: 1 }, callback);
  }

  // Phase 9: Trading Operations
  getProposal(proposal, callback) {
    this.send({ proposal: 1, ...proposal }, callback);
  }

  buyContract(proposalId, price, callback) {
    this.send({ buy: proposalId, price }, callback);
  }

  // Phase 10: System
  ping(callback) {
    this.send({ ping: 1 }, callback);
  }

  forget(id) {
    this.send({ forget: id });
  }
}