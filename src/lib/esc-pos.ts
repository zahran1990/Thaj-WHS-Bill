/**
 * Utility for generating ESC/POS binary data and handling Web Bluetooth printing.
 * Optimized for 80mm (48-column) thermal printers like Xprinter.
 */

import { format } from "date-fns";
import type { ReceiptItem } from "./types";

const ESC = 0x1b;
const GS = 0x1d;

const COMMANDS = {
  INIT: new Uint8Array([ESC, 0x40]),
  CENTER: new Uint8Array([ESC, 0x61, 0x01]),
  LEFT: new Uint8Array([ESC, 0x61, 0x00]),
  RIGHT: new Uint8Array([ESC, 0x61, 0x02]),
  
  // Size and weight commands
  BOLD_ON: new Uint8Array([ESC, 0x45, 0x01]),
  BOLD_OFF: new Uint8Array([ESC, 0x45, 0x00]),
  DOUBLE_STRIKE_ON: new Uint8Array([ESC, 0x47, 0x01]),
  DOUBLE_STRIKE_OFF: new Uint8Array([ESC, 0x47, 0x00]),
  
  // Character scaling (GS ! n)
  // n = 0x00 (Normal), 0x11 (Double Width + Height)
  SIZE_NORMAL: new Uint8Array([GS, 0x21, 0x00]),
  SIZE_HEADER: new Uint8Array([GS, 0x21, 0x11]), // Double Width + Height for proportional scaling
  
  FONT_A: new Uint8Array([ESC, 0x4d, 0x00]),
  CUT: new Uint8Array([GS, 0x56, 0x01]),
};

/**
 * Encodes a string into a Uint8Array using a simple ASCII approach.
 */
function encode(text: string): Uint8Array {
  const encoder = new TextEncoder();
  return encoder.encode(text);
}

/**
 * Joins multiple Uint8Arrays into one.
 */
function join(arrays: Uint8Array[]): Uint8Array {
  const totalLength = arrays.reduce((acc, arr) => acc + arr.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const arr of arrays) {
    result.set(arr, offset);
    offset += arr.length;
  }
  return result;
}

/**
 * Centers text within a specific width.
 */
function centerText(text: string, width: number): string {
  if (text.length >= width) return text.substring(0, width);
  const leftPadding = Math.floor((width - text.length) / 2);
  const rightPadding = width - text.length - leftPadding;
  return " ".repeat(leftPadding) + text + " ".repeat(rightPadding);
}

/**
 * Generates the ESC/POS payload for a receipt.
 * Width is set to 48 characters for 80mm printers.
 */
export function generateEscPos(
  items: ReceiptItem[],
  total: number,
  date: Date,
  customerName?: string
): Uint8Array {
  const width = 48; // Standard for 80mm printers
  const separator = "-".repeat(width);

  const parts: Uint8Array[] = [COMMANDS.INIT];

  // Header - Double Width + Double Height for professional big font
  parts.push(COMMANDS.CENTER, COMMANDS.SIZE_HEADER, COMMANDS.BOLD_ON, COMMANDS.DOUBLE_STRIKE_ON);
  parts.push(encode("THAJ BAKERS\n"));
  parts.push(encode("& CHINESE\n"));
  parts.push(encode("RESTAURANT\n"));
  parts.push(COMMANDS.SIZE_NORMAL, COMMANDS.BOLD_OFF, COMMANDS.DOUBLE_STRIKE_OFF, encode("\n"));

  // Date/Customer Info - Single Line
  parts.push(COMMANDS.LEFT, COMMANDS.FONT_A, COMMANDS.SIZE_NORMAL);
  const dateStr = format(date, "PP");
  
  if (customerName) {
    const custStr = `Customer: ${customerName.toUpperCase()}`;
    const totalChars = custStr.length + dateStr.length;
    if (totalChars + 2 <= width) {
      const paddingSize = width - totalChars;
      const padding = " ".repeat(paddingSize);
      parts.push(encode(`${custStr}${padding}${dateStr}\n`));
    } else {
      parts.push(encode(`${custStr}\n${dateStr.padStart(width)}\n`));
    }
  } else {
    parts.push(encode(dateStr.padStart(width) + "\n"));
  }
  
  parts.push(encode(separator + "\n"));

  // Table Header
  const h1 = "Item".padEnd(21);
  const h2 = centerText("Qty", 7);
  const h3 = centerText("Price", 10);
  const h4 = "Total".padStart(10);
  parts.push(COMMANDS.BOLD_ON, COMMANDS.DOUBLE_STRIKE_ON, encode(h1 + h2 + h3 + h4 + "\n"), COMMANDS.BOLD_OFF, COMMANDS.DOUBLE_STRIKE_OFF);
  
  parts.push(encode(separator + "\n"));

  // Items
  items.forEach((item) => {
    const itemTotal = (item.quantity || 1) * (item.price || 0);
    const nameStr = (item.name || "").toUpperCase().padEnd(21).substring(0, 21);
    const qtyStr = centerText(`${item.quantity || 1} x`, 7);
    const priceStr = centerText((item.price || 0).toFixed(2), 10);
    const totalStr = itemTotal.toFixed(2).padStart(10);
    parts.push(encode(`${nameStr}${qtyStr}${priceStr}${totalStr}\n`));
  });

  parts.push(encode(separator + "\n"));

  // Grand Total - Double Size to match System Print hierarchy
  // Double width effectively makes the line 24 columns wide instead of 48
  const headerWidth = 24; 
  const totalLabel = "GRAND TOTAL";
  const totalValue = `Rs.${total.toFixed(2)}`;
  const paddingSize = headerWidth - totalLabel.length - totalValue.length;
  const padding = " ".repeat(Math.max(0, paddingSize));
  
  parts.push(COMMANDS.SIZE_HEADER, COMMANDS.BOLD_ON, COMMANDS.DOUBLE_STRIKE_ON);
  parts.push(encode(`${totalLabel}${padding}${totalValue}\n`));
  parts.push(COMMANDS.SIZE_NORMAL, COMMANDS.BOLD_OFF, COMMANDS.DOUBLE_STRIKE_OFF);

  // Footer
  parts.push(encode("\n"), COMMANDS.CENTER, encode("Thank you for visiting!\n"));
  parts.push(encode("Visit again soon\n"));
  parts.push(encode("\n\n\n\n\n"), COMMANDS.CUT);

  return join(parts);
}

/**
 * Attempts to print via Web Bluetooth.
 */
export async function printViaBluetooth(data: Uint8Array): Promise<void> {
  if (!navigator.bluetooth) {
    throw new Error("Bluetooth is not supported in this browser. Please use Chrome on Android.");
  }

  try {
    const device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: [
        "000018f0-0000-1000-8000-00805f9b34fb", // Xprinter specific
        "0000ff00-0000-1000-8000-00805f9b34fb", // Common Custom
        "0000fee7-0000-1000-8000-00805f9b34fb", // Generic
        "49535343-fe7d-4ae5-8fa9-9fafd205e455", // ISSC
        "e7e11000-4965-11e4-845a-0002a5d5c51b", // Another Generic
      ],
    });

    const server = await device.gatt?.connect();
    if (!server) throw new Error("Could not connect to printer server.");

    const services = await server.getPrimaryServices();
    let targetCharacteristic: BluetoothRemoteGATTCharacteristic | null = null;

    for (const service of services) {
      const characteristics = await service.getCharacteristics();
      for (const char of characteristics) {
        if (char.properties.write || char.properties.writeWithoutResponse) {
          targetCharacteristic = char;
          break;
        }
      }
      if (targetCharacteristic) break;
    }

    if (!targetCharacteristic) {
      throw new Error("No writable channel found on this printer.");
    }

    // Xprinter sensitive data chunking
    const chunkSize = 20;
    for (let i = 0; i < data.length; i += chunkSize) {
      const chunk = data.slice(i, i + chunkSize);
      if (targetCharacteristic.properties.writeWithoutResponse) {
        await targetCharacteristic.writeValueWithoutResponse(chunk);
      } else {
        await targetCharacteristic.writeValue(chunk);
      }
      // Delay to prevent buffer overflow
      await new Promise(resolve => setTimeout(resolve, 30));
    }

    await new Promise(resolve => setTimeout(resolve, 1000));
    await server.disconnect();
  } catch (error: any) {
    if (error.name === "NotFoundError" || error.name === "AbortError") return;
    throw error;
  }
}
