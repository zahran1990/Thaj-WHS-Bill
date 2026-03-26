"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useForm, type SubmitHandler, type UseFormReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Plus,
  Trash2,
  Printer,
  Eye,
  X,
  FileText,
  ShoppingBasket,
  UserPlus,
  Save,
  FileArchive,
  Pencil,
  Download,
  Loader2,
  Bluetooth,
} from "lucide-react";
import { format } from "date-fns";
import { collection, query, orderBy, getDocs } from "firebase/firestore";

import { useAuth, useCollection, useFirestore, useUser, useMemoFirebase } from "@/firebase";
import { ensureSignIn } from "@/lib/auth";
import { saveInvoice, updateInvoice, deleteInvoice } from "@/lib/invoices";
import { generateEscPos, printViaBluetooth } from "@/lib/esc-pos";
import type { ReceiptItem, Receipt } from "@/lib/types";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogClose,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";

const formSchema = z.object({
  name: z.string().min(1, "Item name is required."),
  quantity: z.coerce.number().int().min(1, "Quantity must be at least 1.").nullable(),
  price: z.coerce.number().min(0, "Price cannot be negative.").nullable(),
});

type FormValues = z.infer<typeof formSchema>;

const formatCurrency = (amount: number) => {
  return `Rs. ${new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)}`;
};

/**
 * Centers text within a specific width for text-based previews.
 */
function centerText(text: string, width: number): string {
  if (text.length >= width) return text.substring(0, width);
  const leftPadding = Math.floor((width - text.length) / 2);
  const rightPadding = width - text.length - leftPadding;
  return " ".repeat(leftPadding) + text + " ".repeat(rightPadding);
}

const generateReceiptText = (
  items: ReceiptItem[],
  total: number,
  date: Date,
  customerName?: string
) => {
  const width = 48; // Optimized for 80mm/System Print
  const separator = '-'.repeat(width);
  let receipt = centerText(`THAJ BAKERS & CHINESE RESTAURANT`, width);

  receipt += `\n`;
  const dateStr = `${format(date, "PP")}`;
  if (customerName) {
    const custStr = `Customer: ${customerName}`;
    const totalLineLen = custStr.length + dateStr.length + 2;
    if (totalLineLen <= width) {
        const padding = " ".repeat(width - custStr.length - dateStr.length);
        receipt += `\n${custStr}${padding}${dateStr}`;
    } else {
        receipt += `\n${custStr.substring(0, width - dateStr.length - 2)}  ${dateStr}`;
    }
  } else {
    receipt += `\n${dateStr.padStart(width)}`;
  }

  receipt += `\n${separator}\n`;
  
  // Table Header matching System Print Alignment
  const h1 = "Item".padEnd(21);
  const h2 = centerText("Qty", 7);
  const h3 = centerText("Price", 10);
  const h4 = "Total".padStart(10);
  receipt += `${h1}${h2}${h3}${h4}\n${separator}`;
  
  const itemsText = items
    .map(
      (item) => {
        const itemTotal = (item.quantity || 1) * (item.price || 0);
        const nameStr = (item.name || "").padEnd(21).substring(0, 21);
        const qtyStr = centerText(`${item.quantity || 1} x`, 7);
        const priceStr = centerText((item.price || 0).toFixed(2), 10);
        const totalStr = itemTotal.toFixed(2).padStart(10);
        return `${nameStr}${qtyStr}${priceStr}${totalStr}`;
      }
    )
    .join("\n");
  
  if (items.length > 0) {
      receipt += `\n${itemsText}`;
  }

  receipt += `\n${separator}`;
  
  const totalLabel = "GRAND TOTAL";
  const totalValue = `Rs. ${total.toFixed(2)}`;
  const paddingSize = width - totalLabel.length - totalValue.length;
  const padding = " ".repeat(Math.max(0, paddingSize));
  
  receipt += `\n${totalLabel}${padding}${totalValue}`;

  return receipt;
};

const ReceiptPreview = ({
  items,
  total,
  customerName,
  date,
}: {
  items: ReceiptItem[];
  total: number;
  customerName?: string;
  date: Date | null;
}) => {
  const [receiptText, setReceiptText] = useState("Generating preview...");
  
  useEffect(() => {
    if (date) {
      setReceiptText(generateReceiptText(items, total, date, customerName));
    }
  }, [items, total, customerName, date]);

  return (
    <DialogContent className="max-w-sm sm:max-w-md md:max-w-lg lg:max-w-xl">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <FileText className="h-5 w-5" />
          Receipt Preview
        </DialogTitle>
      </DialogHeader>
      <div className="bg-neutral-100 dark:bg-neutral-800 rounded-lg p-4 font-code text-xs sm:text-sm text-neutral-800 dark:text-neutral-200 overflow-x-auto whitespace-pre">
        <pre>{receiptText}</pre>
      </div>
    </DialogContent>
  );
};

const PrintableReceipt = ({
  items,
  total,
  customerName,
  date,
}: {
  items: ReceiptItem[];
  total: number;
  customerName?: string;
  date: Date | null;
}) => {
  return (
    <div
      id="printable-receipt"
      className="hidden print:block font-body text-black"
    >
      <div className="receipt-heading">Thaj Bakers</div>
      <div className="receipt-subheading">& Chinese Restaurant</div>
      
      <div className="date-customer-info">
        <div className="flex flex-col">
          <span className="customer-info">{customerName ? `Customer: ${customerName}` : "Walk-in Customer"}</span>
        </div>
        <div className="date-info">
          {date ? format(date, "PPP") : ""}
        </div>
      </div>

      <table className="print-table">
        <thead>
          <tr>
            <th className="item-col">Item</th>
            <th className="qty-col">Qty</th>
            <th className="price-col">Rate</th>
            <th className="total-col">Amount</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={`print-${item.id}`}>
              <td className="item-col">{item.name}</td>
              <td className="qty-col">{item.quantity} x</td>
              <td className="price-col">{(item.price || 0).toFixed(2)}</td>
              <td className="total-col">
                {((item.quantity || 1) * (item.price || 0)).toFixed(2)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="grand-total">
        <span>TOTAL AMOUNT</span>
        <span>Rs. {total.toFixed(2)}</span>
      </div>

      <div className="footer">
        <p>Thank You</p>
      </div>
    </div>
  );
};

function SavedInvoicesDialog({
  onLoad,
  onEdit,
  onDelete,
}: {
  onLoad: (invoice: Receipt) => void;
  onEdit: (invoice: Receipt) => void;
  onDelete: (invoiceId: string) => Promise<void>;
}) {
  const { user } = useUser();
  const db = useFirestore();

  const invoicesQuery = useMemoFirebase(
    () =>
      user && db
        ? query(
            collection(db, "users", user.uid, "receipts"),
            orderBy("createdAt", "desc")
          )
        : null,
    [db, user]
  );
  
  const { data: invoices, isLoading } = useCollection<Receipt>(invoicesQuery);

  return (
    <DialogContent className="max-w-3xl">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <FileArchive className="h-5 w-5" />
          Saved Bills
        </DialogTitle>
      </DialogHeader>
      <div>
        {isLoading && <p>Loading invoices...</p>}
        {!isLoading && (!invoices || invoices.length === 0) && (
          <p className="text-muted-foreground">You have no saved bills yet.</p>
        )}
        {invoices && invoices.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-center">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoices.map((invoice) => (
                <TableRow key={invoice.id}>
                  <TableCell>
                    {invoice.createdAt
                      ? format(invoice.createdAt.toDate(), "PPpp")
                      : "N/A"}
                  </TableCell>
                  <TableCell>{invoice.customerName || "N/A"}</TableCell>
                  <TableCell className="text-right">
                    {formatCurrency(invoice.totalAmount)}
                  </TableCell>
                  <TableCell className="flex justify-center items-center gap-1">
                    <DialogClose asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onLoad(invoice)}
                        aria-label="Load"
                      >
                        <Download className="h-4 w-4" />
                      </Button>
                    </DialogClose>
                     <DialogClose asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onEdit(invoice)}
                        aria-label="Edit"
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                    </DialogClose>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-destructive/70 hover:text-destructive"
                      onClick={() => onDelete(invoice.id)}
                      aria-label="Delete"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </DialogContent>
  );
}

function MainContent({
  editingInvoiceId,
  editingItemId,
  customerName,
  setCustomerName,
  form,
  handleAddItem,
  items,
  handleEditItem,
  handleRemoveItem,
  total,
  handleSaveBill,
  previewOpen,
  setPreviewOpen,
  isMounted,
  currentDate,
  handlePrint,
  handleThermalPrint,
  isSaving,
  isPrintingThermal,
  handleClear,
}: {
  editingInvoiceId: string | null;
  editingItemId: string | null;
  customerName: string;
  setCustomerName: (name: string) => void;
  form: UseFormReturn<FormValues>;
  handleAddItem: SubmitHandler<FormValues>;
  items: ReceiptItem[];
  handleEditItem: (item: ReceiptItem) => void;
  handleRemoveItem: (id: string) => void;
  total: number;
  handleSaveBill: () => Promise<void>;
  previewOpen: boolean;
  setPreviewOpen: (open: boolean) => void;
  isMounted: boolean;
  currentDate: Date | null;
  handlePrint: () => void;
  handleThermalPrint: () => void;
  isSaving: boolean;
  isPrintingThermal: boolean;
  handleClear: () => void;
}) {
  return (
    <>
      <Card className="mb-6 shadow-md border-primary/20">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-lg font-headline">{editingItemId ? "Edit Item" : "Add Item"}</CardTitle>
            <div className="relative">
              <UserPlus className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Customer Name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value.toUpperCase())}
                className="pl-10 w-[220px]"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    form.setFocus("name");
                  }
                }}
              />
            </div>
          </div>
        </CardHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(handleAddItem)}>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem className="md:col-span-1">
                      <FormLabel>Item Name</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="e.g., Coffee"
                          {...field}
                          onChange={(e) => field.onChange(e.target.value.toUpperCase())}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              form.setFocus("quantity");
                            }
                          }}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="quantity"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Quantity</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          {...field}
                          value={field.value ?? ""}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              form.setFocus("price");
                            }
                          }}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="price"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Price (Rs.)</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          step="0.01"
                          {...field}
                          value={field.value ?? ""}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              form.handleSubmit(handleAddItem)();
                            }
                          }}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </CardContent>
            <CardFooter>
              <Button
                type="submit"
                className="w-full bg-primary/90 hover:bg-primary text-primary-foreground"
              >
                {editingItemId ? <Pencil className="mr-2 h-4 w-4" /> : <Plus className="mr-2 h-4 w-4" />}
                {editingItemId ? 'Update Item' : 'Add Item to Receipt'}
              </Button>
            </CardFooter>
          </form>
        </Form>
      </Card>

      <Card className="shadow-md border-primary/20">
        <CardHeader>
          <CardTitle className="text-lg font-headline">
            Current Transaction
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {items.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[200px]">Item Name</TableHead>
                  <TableHead>Qty</TableHead>
                  <TableHead>Price</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-center">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium">{item.name}</TableCell>
                    <TableCell>{item.quantity} x</TableCell>
                    <TableCell>{formatCurrency(item.price)}</TableCell>
                    <TableCell className="text-right">
                      {formatCurrency(item.quantity * item.price)}
                    </TableCell>
                    <TableCell className="text-center">
                      <div className="flex justify-center items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleEditItem(item)}
                          className="hover:text-accent-foreground hover:bg-accent/10 h-8 w-8"
                          aria-label={`Edit ${item.name}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleRemoveItem(item.id)}
                          className="text-destructive/70 hover:text-destructive hover:bg-destructive/10 h-8 w-8"
                          aria-label={`Remove ${item.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-center text-muted-foreground py-10 px-6">
              <ShoppingBasket className="h-12 w-12 mb-4" />
              <p className="font-semibold">No items added yet.</p>
              <p className="text-sm">
                Use the form above to add items to the transaction.
              </p>
            </div>
          )}
        </CardContent>
        {items.length > 0 && (
          <CardFooter className="flex-col items-stretch space-y-4 pt-4 mt-4 border-t">
            <div className="flex justify-between items-center text-lg font-bold font-headline">
              <span>Grand Total</span>
              <span className="text-2xl">{formatCurrency(total)}</span>
            </div>
             <Button
                onClick={handleSaveBill}
                disabled={items.length === 0 || isSaving}
                className="bg-accent hover:bg-accent/90"
              >
                {isSaving ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Save className="mr-2 h-4 w-4" />
                )}
                {editingInvoiceId ? 'Update Bill' : 'Save Bill'}
              </Button>
          </CardFooter>
        )}
      </Card>

      <div className="mt-6 flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-4">
          <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" disabled={items.length === 0} className="w-full">
                <Eye className="mr-2 h-4 w-4" />
                Preview
              </Button>
            </DialogTrigger>
            {isMounted && <ReceiptPreview
              items={items}
              total={total}
              customerName={customerName}
              date={currentDate}
            />}
          </Dialog>

          <Button
            onClick={handlePrint}
            disabled={items.length === 0}
            variant="outline"
            className="w-full"
          >
            <Printer className="mr-2 h-4 w-4" />
            System Print
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <Button
            onClick={handleClear}
            variant="outline"
            disabled={items.length === 0 && !customerName}
            className="w-full h-12 text-lg font-semibold"
          >
            <X className="mr-2 h-5 w-5" />
            Clear Bill
          </Button>
          <Button
            onClick={handleThermalPrint}
            disabled={items.length === 0 || isPrintingThermal}
            className="bg-accent hover:bg-accent/90 w-full h-12 text-lg font-bold"
          >
            {isPrintingThermal ? (
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
            ) : (
              <Bluetooth className="mr-2 h-5 w-5" />
            )}
            ANDROID PRINT
          </Button>
        </div>
      </div>

    </>
  )
}

export default function PrintQuickPage() {
  const auth = useAuth();
  const { user, isUserLoading: userLoading } = useUser();
  const db = useFirestore();
  const { toast } = useToast();

  const [items, setItems] = useState<ReceiptItem[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [currentDate, setCurrentDate] = useState<Date | null>(null);
  const [isMounted, setIsMounted] = useState(false);
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [currentReceiptId, setCurrentReceiptId] = useState<string>('');
  const [invoiceToDelete, setInvoiceToDelete] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [savedInvoicesOpen, setSavedInvoicesOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isPrintingThermal, setIsPrintingThermal] = useState(false);


  useEffect(() => {
    ensureSignIn(auth);
  }, [auth]);

  useEffect(() => {
    setCurrentReceiptId(crypto.randomUUID());
    setCurrentDate(new Date());
    setIsMounted(true);
  }, []);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      quantity: null,
      price: null,
    },
  });

  const total = items.reduce((acc, item) => acc + (item.price || 0) * (item.quantity || 1), 0);
  
  const handleAddItem: SubmitHandler<FormValues> = (data) => {
    if (editingItemId) {
      setItems(items => items.map(item =>
        item.id === editingItemId
          ? { ...item, name: data.name, quantity: data.quantity || 1, price: data.price ?? 0 }
          : item
      ));
      setEditingItemId(null);
    } else {
      const newItem: ReceiptItem = {
        id: crypto.randomUUID(),
        name: data.name,
        quantity: data.quantity || 1,
        price: data.price ?? 0,
        receiptId: currentReceiptId,
      };
      setItems((prevItems) => [...prevItems, newItem]);
    }
    form.reset();
    setTimeout(() => {
      form.setFocus("name");
    }, 0);
  };

  const handleEditItem = useCallback((itemToEdit: ReceiptItem) => {
    setEditingItemId(itemToEdit.id);
    form.setValue('name', itemToEdit.name);
    form.setValue('quantity', itemToEdit.quantity);
    form.setValue('price', itemToEdit.price);
    form.setFocus('name');
  }, [form]);

  const handleClear = useCallback(() => {
    setItems([]);
    setCustomerName("");
    setEditingInvoiceId(null);
    setEditingItemId(null);
    setCurrentReceiptId(crypto.randomUUID());
    form.reset();
  }, [form]);

  const handleRemoveItem = useCallback((id: string) => {
    if (editingItemId === id) {
      setEditingItemId(null);
      form.reset();
    }
    setItems((prevItems) => prevItems.filter((item) => item.id !== id));
  }, [editingItemId, form]);

  const handlePrint = useCallback(() => {
    window.print();
  }, []);

  const handleThermalPrint = useCallback(async () => {
    if (items.length === 0 || !currentDate) return;
    
    setIsPrintingThermal(true);
    try {
      const data = generateEscPos(items, total, currentDate, customerName);
      await printViaBluetooth(data);
      toast({
        title: "Printing Started",
        description: "Connecting and sending data to the printer...",
      });
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Printing Failed",
        description: error.message || "Could not connect to the thermal printer.",
      });
    } finally {
      setIsPrintingThermal(false);
    }
  }, [items, total, currentDate, customerName, toast]);

  const handleSaveBill = useCallback(async () => {
    if (!user || !db) {
      toast({
        variant: "destructive",
        title: "Error",
        description: "Cannot save bill. User or database not available.",
      });
      return;
    }
    setIsSaving(true);
    try {
      const receiptData: Receipt = {
        id: editingInvoiceId || currentReceiptId,
        dateTime: new Date().toISOString(),
        totalAmount: total,
        customerName: customerName,
        userId: user.uid,
      };

      if (editingInvoiceId) {
        await updateInvoice(db, user.uid, receiptData, items);
        toast({ title: "Bill Updated!", description: "Your changes have been saved." });
      } else {
        await saveInvoice(db, user.uid, receiptData, items);
        toast({ title: "Bill Saved!", description: "Your bill has been saved." });
      }
      handleClear();
    } catch (e: any) {
      toast({
        variant: "destructive",
        title: "Uh oh! Something went wrong.",
        description: e.message || "Could not save the bill.",
      });
    } finally {
      setIsSaving(false);
    }
  }, [user, db, toast, customerName, items, total, editingInvoiceId, handleClear, currentReceiptId]);

  const handleLoadInvoice = useCallback(async (invoice: Receipt) => {
    if (!user || !db) return;
    
    try {
        const itemsColRef = collection(db, 'users', user.uid, 'receipts', invoice.id, 'receiptItems');
        const itemsSnapshot = await getDocs(itemsColRef);
        const loadedItems = itemsSnapshot.docs.map(doc => doc.data() as ReceiptItem);

        const newReceiptId = crypto.randomUUID();
        setCurrentReceiptId(newReceiptId);
        setCustomerName(invoice.customerName);
        setItems(loadedItems.map(item => ({
          ...item,
          id: crypto.randomUUID(),
          receiptId: newReceiptId,
        })));
        setEditingInvoiceId(null);
        toast({ title: "Bill Loaded", description: "A copy of the saved bill has been loaded." });
    } catch (e: any) {
        toast({
            variant: "destructive",
            title: "Uh oh! Something went wrong.",
            description: e.message || "Could not load the bill.",
        });
    }
  }, [db, user, toast]);
  
  const handleEditInvoice = useCallback(async (invoice: Receipt) => {
    if (!user || !db) return;

    try {
        const itemsColRef = collection(db, 'users', user.uid, 'receipts', invoice.id, 'receiptItems');
        const itemsSnapshot = await getDocs(itemsColRef);
        const loadedItems = itemsSnapshot.docs.map(doc => doc.data() as ReceiptItem);

        setCustomerName(invoice.customerName);
        setItems(loadedItems);
        setEditingInvoiceId(invoice.id);
        setCurrentReceiptId(invoice.id);
        toast({ title: "Editing Bill", description: "The saved bill has been loaded for editing." });
    } catch (e: any) {
        toast({
            variant: "destructive",
            title: "Uh oh! Something went wrong.",
            description: e.message || "Could not load the bill for editing.",
        });
    }
  }, [db, user, toast]);
  
  const handleDeleteInvoice = useCallback(async (invoiceId: string) => {
    if (!user || !db) return;
    setIsDeleting(true);
    try {
      await deleteInvoice(db, user.uid, invoiceId);
      toast({ variant: "destructive", title: "Bill Deleted", description: "The bill has been permanently deleted." });
      setInvoiceToDelete(null);
    } catch(e: any) {
       toast({
        variant: "destructive",
        title: "Uh oh! Something went wrong.",
        description: e.message || "Could not delete the bill.",
      });
    } finally {
      setIsDeleting(false);
    }
  }, [user, db, toast]);
  
  return (
    <div className="min-h-screen w-full bg-background dark:bg-black">
      <main className="max-w-2xl mx-auto py-8 px-4 print:hidden">
        <header className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-headline font-bold text-gray-800 dark:text-gray-100">
            Thaj Bakers & Chinese Restaurant
          </h1>
          <div className="flex items-center gap-2">
             <Dialog open={savedInvoicesOpen} onOpenChange={setSavedInvoicesOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <FileArchive className="mr-2 h-4 w-4" />
                  Saved Bills
                </Button>
              </DialogTrigger>
              <SavedInvoicesDialog
                  onLoad={handleLoadInvoice}
                  onEdit={handleEditInvoice}
                  onDelete={async (id) => {
                    setInvoiceToDelete(id);
                    setSavedInvoicesOpen(false);
                  }}
              />
            </Dialog>
          </div>
        </header>

        {userLoading ? (
            <div className="flex justify-center items-center py-20">
                <Loader2 className="h-8 w-8 animate-spin" />
            </div>
        ) : <MainContent 
              editingInvoiceId={editingInvoiceId}
              editingItemId={editingItemId}
              customerName={customerName}
              setCustomerName={setCustomerName}
              form={form}
              handleAddItem={handleAddItem}
              items={items}
              handleEditItem={handleEditItem}
              handleRemoveItem={handleRemoveItem}
              total={total}
              handleSaveBill={handleSaveBill}
              previewOpen={previewOpen}
              setPreviewOpen={setPreviewOpen}
              isMounted={isMounted}
              currentDate={currentDate}
              handlePrint={handlePrint}
              handleThermalPrint={handleThermalPrint}
              isSaving={isSaving}
              isPrintingThermal={isPrintingThermal}
              handleClear={handleClear}
            />}

      </main>
      {isMounted && <PrintableReceipt
        items={items}
        total={total}
        customerName={customerName}
        date={currentDate}
      />}
       <AlertDialog open={!!invoiceToDelete} onOpenChange={(open) => !open && setInvoiceToDelete(null)}>
        <AlertDialogContent className="print:hidden">
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone. This will permanently delete this bill from our servers.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setInvoiceToDelete(null)}>Cancel</AlertDialogCancel>
            <AlertDialogAction 
              onClick={() => invoiceToDelete && handleDeleteInvoice(invoiceToDelete)}
              disabled={isDeleting}
            >
              {isDeleting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
