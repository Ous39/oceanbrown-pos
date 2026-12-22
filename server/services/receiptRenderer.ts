import puppeteer, { Browser } from "puppeteer";
import type { Sale, Customer, SaleItem } from "@shared/schema";
import { execSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

// Load logo as base64 at startup
let logoBase64 = "";
try {
  const logoPath = path.join(process.cwd(), "attached_assets", "jallows-fruits_logo_1770217997132.png");
  if (fs.existsSync(logoPath)) {
    const logoBuffer = fs.readFileSync(logoPath);
    logoBase64 = `data:image/png;base64,${logoBuffer.toString("base64")}`;
  }
} catch (err) {
  console.warn("Could not load logo for receipts:", err);
}

function commandExists(command: string): boolean {
  try {
    const checkCommand = process.platform === "win32" ? `where ${command}` : `command -v ${command}`;
    execSync(checkCommand, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function findChromiumPath(): string | undefined {
  const envPath = process.env.PUPPETEER_EXECUTABLE_PATH || process.env.CHROME_BIN;
  if (envPath && fs.existsSync(envPath)) {
    return envPath;
  }

  try {
    const bundledPath = puppeteer.executablePath();
    if (bundledPath && fs.existsSync(bundledPath)) {
      return bundledPath;
    }
  } catch {
    // Ignore and continue to OS-specific lookup.
  }

  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA || "";
    const programFiles = process.env.PROGRAMFILES || "C:\\Program Files";
    const programFilesX86 = process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)";

    const candidates = [
      path.join(programFiles, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(programFilesX86, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(programFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
      path.join(programFilesX86, "Microsoft", "Edge", "Application", "msedge.exe"),
      path.join(localAppData, "Microsoft", "Edge", "Application", "msedge.exe"),
    ];

    return candidates.find((candidate) => candidate && fs.existsSync(candidate));
  }

  if (process.platform === "darwin") {
    const candidates = [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ];

    return candidates.find((candidate) => fs.existsSync(candidate));
  }

  const linuxCommands = ["chromium-browser", "chromium", "google-chrome", "google-chrome-stable", "microsoft-edge"];
  for (const command of linuxCommands) {
    if (!commandExists(command)) continue;
    try {
      const resolved = execSync(`command -v ${command}`, { encoding: "utf-8" }).trim();
      if (resolved && fs.existsSync(resolved)) {
        return resolved;
      }
    } catch {
      // Ignore and try the next candidate.
    }
  }

  return undefined;
}

async function launchBrowser(): Promise<Browser> {
  const executablePath = findChromiumPath();
  const isLinux = process.platform === "linux";

  const args = [
    "--disable-dev-shm-usage",
    "--disable-extensions",
    "--disable-features=Translate,BackForwardCache,AcceptCHFrame,MediaRouter",
    "--disable-gpu",
    "--hide-scrollbars",
    "--mute-audio",
    "--no-first-run",
    "--no-default-browser-check",
  ];

  if (isLinux) {
    args.push("--no-sandbox", "--disable-setuid-sandbox", "--no-zygote", "--single-process");
  }

  try {
    return await puppeteer.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args,
      protocolTimeout: 120000,
    });
  } catch (error) {
    console.error("Failed to launch Chromium for receipt rendering", {
      platform: os.platform(),
      executablePath: executablePath || "bundled-default",
      error,
    });
    throw error;
  }
}

interface ReceiptItem extends SaleItem {
  productName: string;
  productSku: string;
  displaySaleQuantity?: number;
  displayStockQuantity?: number;
  displaySalesMethod?: string;
  displaySalesMethodLabel?: string;
  displaySalesMethodFactor?: number;
}

export interface BusinessProfile {
  name?: string;
  phone?: string;
  phoneSecondary?: string;
  email?: string;
  address?: string;
  tagline?: string;
  footerLine1?: string;
  footerLine2?: string;
}

interface ReceiptData {
  sale: Sale;
  customer: Customer | null;
  items: ReceiptItem[];
  employee?: { name: string } | null;
  businessProfile?: BusinessProfile | null;
}

function formatMethodLabel(method?: string): string {
  if (!method) return "Unit";
  return method
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function safeNumber(value: unknown, fallback = 0): number {
  const parsed = parseFloat(String(value ?? fallback));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function enrichReceiptItems(items: ReceiptItem[]) {
  return items.map((item) => {
    const saleQty = safeNumber((item as any).displaySaleQuantity ?? (item as any).saleQuantity ?? item.quantity, 0);
    const stockQty = safeNumber((item as any).displayStockQuantity ?? item.quantity, 0);
    const salesMethodName = String(
      (item as any).displaySalesMethod ??
        (item as any).salesMethodName ??
        "unit"
    );

    return {
      ...item,
      displaySaleQuantity: saleQty,
      displayStockQuantity: stockQty,
      displaySalesMethod: salesMethodName,
      displaySalesMethodLabel:
        (item as any).displaySalesMethodLabel || formatMethodLabel(salesMethodName),
      displaySalesMethodFactor: safeNumber(
        (item as any).displaySalesMethodFactor ?? (item as any).salesMethodFactor ?? 1,
        1
      ),
    };
  });
}

function getPaymentStatusMessage(sale: Sale): string {
  const balance = safeNumber(sale.balance);

  if (sale.paymentStatus === "paid") {
    return "PAID IN FULL - Thank you!";
  }

  if (sale.paymentStatus === "partial") {
    return `PARTIAL PAYMENT - Balance: GMD ${balance.toFixed(2)}`;
  }

  if (sale.paymentStatus === "overdue") {
    return `OVERDUE - Balance: GMD ${balance.toFixed(2)}`;
  }

  return `PAYMENT PENDING - Total Due: GMD ${balance.toFixed(2)}`;
}

const DEFAULT_BUSINESS_PROFILE: Required<BusinessProfile> = {
  name: "Jallow's Fruits",
  phone: "+220 2636118",
  phoneSecondary: "7053641",
  email: "",
  address: "Serekunda, The Gambia",
  tagline: "Quality Fresh Produce",
  footerLine1: "Thank you for your business!",
  footerLine2: "Fresh Produce Importers & Distributors",
};

function normalizeBusinessProfile(profile?: BusinessProfile | null): Required<BusinessProfile> {
  return {
    ...DEFAULT_BUSINESS_PROFILE,
    ...(profile || {}),
  };
}

export function renderReceiptHTML(
  data: ReceiptData,
  options?: { paperWidth?: "standard" | "88mm"; autoPrint?: boolean }
): string {
  const { sale, customer, employee } = data;
  const items = enrichReceiptItems(data.items);
  const business = normalizeBusinessProfile(data.businessProfile);
  const paperWidth = options?.paperWidth || "standard";
  const is88mm = paperWidth === "88mm";

  const invoiceDate = new Date(sale.createdAt).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const subtotal = safeNumber(sale.subtotal);
  const discount = safeNumber(sale.discount);
  const total = safeNumber(sale.total);
  const amountPaid = safeNumber(sale.amountPaid);
  const balance = safeNumber(sale.balance);

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Receipt ${sale.invoiceNumber} - ${business.name}</title>
      <meta charset="utf-8">
      <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body {
          font-family: 'Segoe UI', Arial, sans-serif;
          padding: ${is88mm ? '6mm 4mm' : '24px'};
          width: ${is88mm ? '80mm' : '400px'};
          margin: 0 auto;
          color: #333;
          line-height: 1.4;
          background: white;
        }
        .header {
          text-align: center;
          margin-bottom: 20px;
          padding-bottom: 16px;
          border-bottom: 2px solid #22c55e;
        }
        .logo {
          width: 80px;
          height: 80px;
          border-radius: 12px;
          object-fit: cover;
          margin: 0 auto 12px auto;
          display: block;
        }
        .company-name {
          color: #22c55e;
          font-size: ${is88mm ? '18px' : '24px'};
          font-weight: bold;
          margin-bottom: 4px;
        }
        .company-tagline {
          color: #666;
          font-size: ${is88mm ? '10px' : '12px'};
        }
        .invoice-title {
          font-size: ${is88mm ? '15px' : '18px'};
          font-weight: bold;
          margin-top: 12px;
          color: #333;
        }
        .invoice-number {
          font-weight: bold;
          color: #22c55e;
          font-size: ${is88mm ? '12px' : '14px'};
        }
        .invoice-date {
          font-size: ${is88mm ? '10px' : '12px'};
          color: #666;
          margin-top: 4px;
        }
        .served-by {
          font-size: ${is88mm ? '10px' : '11px'};
          color: #666;
          margin-top: 6px;
          font-style: italic;
        }
        .customer-section {
          margin-bottom: 16px;
          padding: 12px;
          background: #f8f9fa;
          border-radius: 8px;
        }
        .section-title {
          font-size: ${is88mm ? '9px' : '10px'};
          color: #999;
          text-transform: uppercase;
          letter-spacing: 1px;
          margin-bottom: 6px;
        }
        .customer-name {
          font-weight: bold;
          font-size: 14px;
          color: #333;
        }
        .customer-detail {
          font-size: 12px;
          color: #666;
          margin-top: 2px;
        }
        .items-table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 16px;
          font-size: ${is88mm ? '10px' : '12px'};
        }
        .items-table th {
          background: #f8f9fa;
          padding: ${is88mm ? '6px 4px' : '8px 6px'};
          text-align: left;
          font-size: ${is88mm ? '9px' : '10px'};
          text-transform: uppercase;
          letter-spacing: 0.5px;
          color: #666;
          border-bottom: 2px solid #eee;
        }
        .items-table td {
          padding: ${is88mm ? '6px 4px' : '8px 6px'};
          border-bottom: 1px solid #eee;
          vertical-align: top;
        }
        .items-table .sku {
          color: #999;
          font-size: ${is88mm ? '9px' : '10px'};
        }
        .items-table .meta {
          color: #666;
          font-size: 10px;
          margin-top: 4px;
        }
        .items-table .amount {
          text-align: right;
          font-weight: 500;
          white-space: nowrap;
        }
        .items-table .qty {
          text-align: center;
          white-space: nowrap;
        }
        .totals {
          margin-bottom: 16px;
        }
        .totals-row {
          display: flex;
          justify-content: space-between;
          padding: 6px 0;
          font-size: ${is88mm ? '11px' : '12px'};
        }
        .totals-row.subtotal {
          border-bottom: 1px solid #eee;
        }
        .totals-row.total {
          font-size: ${is88mm ? '13px' : '16px'};
          font-weight: bold;
          border-top: 2px solid #333;
          padding-top: 12px;
          margin-top: 8px;
        }
        .totals-row.total .value {
          color: #22c55e;
        }
        .payment-status {
          padding: 12px;
          border-radius: 8px;
          text-align: center;
          font-size: ${is88mm ? '10px' : '12px'};
          font-weight: bold;
          margin-bottom: 16px;
        }
        .payment-status.paid {
          background: #dcfce7;
          color: #166534;
        }
        .payment-status.partial {
          background: #fef3c7;
          color: #92400e;
        }
        .payment-status.pending,
        .payment-status.overdue {
          background: #fee2e2;
          color: #991b1b;
        }
        .notes {
          padding: 10px;
          background: #f8f9fa;
          border-radius: 8px;
          font-size: ${is88mm ? '10px' : '11px'};
          margin-bottom: 16px;
        }
        .notes-title {
          font-size: 10px;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          color: #666;
          margin-bottom: 4px;
        }
        .footer {
          text-align: center;
          padding-top: 16px;
          border-top: 1px solid #eee;
        }
        .footer-text {
          color: #666;
          font-size: ${is88mm ? '10px' : '11px'};
          margin-bottom: 4px;
        }
        .footer-company {
          color: #22c55e;
          font-size: ${is88mm ? '10px' : '12px'};
          font-weight: 600;
        }
      </style>
    </head>
    <body>
      <div data-receipt-root class="receipt-container">
      <div class="header">
        ${logoBase64 ? `<img src="${logoBase64}" alt="${business.name}" class="logo" />` : ""}
        <div class="company-name">${business.name}</div>
        <div class="company-tagline">${[business.phone, business.phoneSecondary].filter(Boolean).join(' / ')}</div>
        ${business.email ? `<div class="company-tagline">${business.email}</div>` : ''}
        <div class="company-tagline">${business.tagline}${business.address ? ` 📍 ${business.address}` : ''}</div>
        <div class="invoice-title">RECEIPT</div>
        <div class="invoice-number">${sale.invoiceNumber}</div>
        <div class="invoice-date">${invoiceDate}</div>
        ${employee?.name ? `<div class="served-by">Served by: ${employee.name}</div>` : ""}
      </div>

      <div class="customer-section">
        <div class="section-title">Customer</div>
        <div class="customer-name">${customer?.name || "Walk-in Customer"}</div>
        ${customer?.phone ? `<div class="customer-detail">Tel: ${customer.phone}</div>` : ""}
        ${customer?.address ? `<div class="customer-detail">${customer.address}</div>` : ""}
        ${customer?.type ? `<div class="customer-detail">Type: ${customer.type}</div>` : ""}
      </div>

      <table class="items-table">
        <thead>
          <tr>
            <th style="width: 45%">Item</th>
            <th class="qty">Sold</th>
            <th class="amount">Price</th>
            <th class="amount">Total</th>
          </tr>
        </thead>
        <tbody>
          ${items
            .map(
              (item) => `
            <tr>
              <td>
                <div>${item.productName}</div>
                <div class="sku">${item.productSku}</div>
                <div class="meta">
                  Method: ${item.displaySalesMethodLabel}
                  ${
                    item.displaySaleQuantity !== item.displayStockQuantity
                      ? `<br>Stock Deduction: ${item.displayStockQuantity}`
                      : ""
                  }
                </div>
              </td>
              <td class="qty">${item.displaySaleQuantity} ${item.displaySalesMethodLabel}</td>
              <td class="amount">GMD ${safeNumber(item.unitPrice).toFixed(2)}</td>
              <td class="amount">GMD ${safeNumber(item.totalPrice).toFixed(2)}</td>
            </tr>
          `
            )
            .join("")}
        </tbody>
      </table>

      <div class="totals">
        <div class="totals-row subtotal">
          <span>Subtotal</span>
          <span>GMD ${subtotal.toFixed(2)}</span>
        </div>
        ${
          discount > 0
            ? `
        <div class="totals-row">
          <span>Discount</span>
          <span>-GMD ${discount.toFixed(2)}</span>
        </div>
        `
            : ""
        }
        <div class="totals-row">
          <span>Total</span>
          <span>GMD ${total.toFixed(2)}</span>
        </div>
        <div class="totals-row">
          <span>Amount Paid</span>
          <span>GMD ${amountPaid.toFixed(2)}</span>
        </div>
        <div class="totals-row total">
          <span>Balance Due</span>
          <span class="value">GMD ${balance.toFixed(2)}</span>
        </div>
      </div>

      <div class="payment-status ${sale.paymentStatus}">
        ${getPaymentStatusMessage(sale)}
      </div>

      ${
        sale.notes
          ? `
      <div class="notes">
        <div class="notes-title">Notes</div>
        <div>${sale.notes}</div>
      </div>
      `
          : ""
      }

      <div class="footer">
        <div class="footer-text">${business.footerLine1}</div>
        <div class="footer-company">${business.name}</div>
        <div class="footer-text">${business.footerLine2}</div>
      </div>
      </div>
      ${options?.autoPrint ? `<script>window.onload = () => { window.print(); };</script>` : ""}
    </body>
    </html>
  `;
}

export async function generateReceiptPDF(data: ReceiptData): Promise<Buffer> {
  const browser = await launchBrowser();
  const page = await browser.newPage();

  try {
    const html = renderReceiptHTML(data, { paperWidth: "standard" });
    await page.setContent(html, { waitUntil: "load" });
    await page.emulateMediaType("screen");

    const pdf = await page.pdf({
      format: "A5",
      printBackground: true,
      margin: {
        top: "10mm",
        right: "10mm",
        bottom: "10mm",
        left: "10mm",
      },
    });

    return Buffer.from(pdf);
  } finally {
    await page.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }
}

export async function generateReceiptImage(data: ReceiptData): Promise<Buffer> {
  const browser = await launchBrowser();
  const page = await browser.newPage();

  try {
    const html = renderReceiptHTML(data, { paperWidth: "standard" });
    await page.setViewport({ width: 400, height: 800 });
    await page.setContent(html, { waitUntil: "load" });
    await page.emulateMediaType("screen");

    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(true))));

    const bodyHandle = await page.$("body");
    const boundingBox = await bodyHandle?.boundingBox();

    const screenshot = await page.screenshot({
      type: "png",
      ...(boundingBox
        ? {
            clip: {
              x: 0,
              y: 0,
              width: Math.max(400, Math.ceil(boundingBox.width || 400)),
              height: Math.min(Math.ceil((boundingBox.height || 800) + 48), 2000),
            },
          }
        : { fullPage: true }),
      omitBackground: false,
    });

    return Buffer.from(screenshot);
  } finally {
    await page.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }
}