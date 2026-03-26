
import {
  collection,
  writeBatch,
  doc,
  serverTimestamp,
  type Firestore,
  deleteDoc,
  getDocs,
} from 'firebase/firestore';
import type { Receipt, ReceiptItem } from './types';

export const saveInvoice = async (db: Firestore, userId: string, receipt: Receipt, items: ReceiptItem[]) => {
  const batch = writeBatch(db);
  
  const receiptRef = doc(db, 'users', userId, 'receipts', receipt.id);
  batch.set(receiptRef, { ...receipt, createdAt: serverTimestamp(), userId });

  items.forEach(item => {
    const itemRef = doc(db, 'users', userId, 'receipts', receipt.id, 'receiptItems', item.id);
    batch.set(itemRef, item);
  });

  await batch.commit();
};

export const updateInvoice = async (db: Firestore, userId: string, receipt: Receipt, items: ReceiptItem[]) => {
  const batch = writeBatch(db);

  const receiptRef = doc(db, 'users', userId, 'receipts', receipt.id);
  batch.update(receiptRef, { ...receipt, userId });

  const itemsCollectionRef = collection(db, 'users', userId, 'receipts', receipt.id, 'receiptItems');
  // Simple approach: delete existing items and add new ones.
  // For more complex scenarios, you might want to diff the items.
  const existingItemsSnapshot = await getDocs(itemsCollectionRef);
  existingItemsSnapshot.forEach(doc => {
    batch.delete(doc.ref);
  });

  items.forEach(item => {
    const itemRef = doc(itemsCollectionRef, item.id);
    batch.set(itemRef, item);
  });

  await batch.commit();
};

export const deleteInvoice = async (db: Firestore, userId: string, receiptId: string) => {
  // To delete a receipt and all its items, we can use a batch or delete subcollection items first.
  // Deleting a document does not delete its subcollections.
  const receiptRef = doc(db, 'users', userId, 'receipts', receiptId);
  const itemsCollectionRef = collection(db, 'users', userId, 'receipts', receiptId, 'receiptItems');

  const itemsSnapshot = await getDocs(itemsCollectionRef);
  const batch = writeBatch(db);
  itemsSnapshot.forEach(doc => {
    batch.delete(doc.ref);
  });
  
  batch.delete(receiptRef);

  await batch.commit();
};
