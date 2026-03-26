
export interface Receipt {
  id: string;
  dateTime: string;
  totalAmount: number;
  customerName: string;
  createdAt?: any; // Using 'any' for serverTimestamp from Firebase
  userId?: string;
}

export interface ReceiptItem {
  id: string;
  receiptId: string;
  name: string;
  quantity: number;
  price: number;
}

export interface SavedInvoice extends Receipt {
  receiptItems: ReceiptItem[];
}
