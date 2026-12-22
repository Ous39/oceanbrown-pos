import puppeteer, { Browser } from "puppeteer";
import { execSync } from "child_process";
import fs from "fs";
import path from "path";

let logoBase64: string = "";
try {
  const logoPath = path.join(process.cwd(), "attached_assets", "jallows-fruits_logo_1770217997132.png");
  if (fs.existsSync(logoPath)) {
    const logoBuffer = fs.readFileSync(logoPath);
    logoBase64 = `data:image/png;base64,${logoBuffer.toString("base64")}`;
  }
} catch (err) {
  console.warn("Could not load logo for PDF exports:", err);
}

function findChromiumPath(): string | undefined {
  if (process.env.PUPPETEER_EXECUTABLE_PATH) {
    return process.env.PUPPETEER_EXECUTABLE_PATH;
  }
  try {
    const chromiumPath = execSync("which chromium", { encoding: "utf-8" }).trim();
    if (chromiumPath) return chromiumPath;
  } catch {}
  return undefined;
}

async function launchBrowser(): Promise<Browser> {
  const executablePath = findChromiumPath();
  return puppeteer.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--no-first-run",
      "--no-zygote",
      "--single-process",
      "--disable-extensions",
    ],
  });
}

export function getLogoBase64(): string {
  return logoBase64;
}

interface SettlementSummary {
  user?: { firstName: string; lastName: string; email: string } | null;
  sales: { count: number; total: number; collected: number; outstanding: number };
  payments: { count: number; total: number };
  expenses: { count: number; total: number; approved: number; pending: number };
  netPosition: number;
}

interface SettlementDetail {
  type: string;
  date: Date;
  reference: string;
  description: string;
  amount: number;
  status?: string;
}

export async function generateSettlementsPDF(
  summary: SettlementSummary,
  details: SettlementDetail[],
  fromDisplay: string,
  toDisplay: string
): Promise<Buffer> {
  const userName = summary.user ? `${summary.user.firstName} ${summary.user.lastName}` : "All Users";
  
  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Settlements Report - Jallow's Fruits</title>
      <meta charset="utf-8">
      <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: Arial, sans-serif; padding: 20px; color: #333; line-height: 1.5; font-size: 12px; }
        .header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 20px; padding-bottom: 15px; border-bottom: 2px solid #22c55e; }
        .company-info { display: flex; align-items: flex-start; gap: 15px; }
        .company-info img { width: 60px; height: 60px; border-radius: 8px; object-fit: cover; }
        .company-info h1 { color: #22c55e; font-size: 20px; margin-bottom: 5px; }
        .company-info p { color: #666; font-size: 11px; margin: 2px 0; }
        .report-info { text-align: right; }
        .report-info h2 { font-size: 18px; color: #333; margin-bottom: 5px; }
        .report-info p { font-size: 11px; color: #666; margin: 2px 0; }
        .summary-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 15px; margin-bottom: 20px; }
        .summary-card { padding: 12px; border: 1px solid #ddd; border-radius: 6px; text-align: center; }
        .summary-card h3 { font-size: 10px; color: #666; text-transform: uppercase; margin-bottom: 8px; }
        .summary-card .value { font-size: 16px; font-weight: bold; margin-bottom: 4px; }
        .summary-card .count { font-size: 10px; color: #666; }
        .summary-card.sales .value { color: #22c55e; }
        .summary-card.payments .value { color: #3b82f6; }
        .summary-card.expenses .value { color: #ef4444; }
        .summary-card.net .value { color: ${summary.netPosition >= 0 ? '#22c55e' : '#ef4444'}; }
        .details-table { width: 100%; border-collapse: collapse; margin-top: 15px; font-size: 11px; }
        .details-table th { background: #f8f9fa; padding: 8px; text-align: left; font-size: 10px; text-transform: uppercase; color: #666; border-bottom: 2px solid #eee; }
        .details-table td { padding: 8px; border-bottom: 1px solid #eee; }
        .details-table .sale-row { background-color: #f0fdf4; }
        .details-table .payment-row { background-color: #eff6ff; }
        .details-table .expense-row { background-color: #fef2f2; }
        .details-table .amount { text-align: right; font-weight: bold; }
        .footer { margin-top: 30px; padding-top: 15px; border-top: 1px solid #eee; text-align: center; color: #999; font-size: 10px; }
      </style>
    </head>
    <body>
      <div class="header">
        <div class="company-info">
          ${logoBase64 ? `<img src="${logoBase64}" alt="Jallow's Fruits" />` : ""}
          <div>
            <h1>Jallow's Fruits</h1>
            <p>Quality Fresh Produce</p>
            <p>SereKunda, The Gambia</p>
            <p>Tel: +220 7053641 / 2636118</p>
          </div>
        </div>
        <div class="report-info">
          <h2>SETTLEMENTS REPORT</h2>
          <p>Period: ${fromDisplay} to ${toDisplay}</p>
          <p>Generated: ${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</p>
          <p>User: ${userName}</p>
        </div>
      </div>

      <div class="summary-grid">
        <div class="summary-card sales">
          <h3>Total Sales</h3>
          <div class="value">${summary.sales.total.toFixed(2)} GMD</div>
          <p class="count">${summary.sales.count} invoices</p>
        </div>
        <div class="summary-card payments">
          <h3>Collected</h3>
          <div class="value">${summary.sales.collected.toFixed(2)} GMD</div>
          <p class="count">${summary.payments.count} payments</p>
        </div>
        <div class="summary-card expenses">
          <h3>Expenses</h3>
          <div class="value">${summary.expenses.total.toFixed(2)} GMD</div>
          <p class="count">${summary.expenses.count} expenses</p>
        </div>
        <div class="summary-card net">
          <h3>Net Position</h3>
          <div class="value">${summary.netPosition.toFixed(2)} GMD</div>
          <p class="count">${summary.netPosition >= 0 ? 'Profit' : 'Loss'}</p>
        </div>
      </div>

      <h3 style="font-size: 14px; margin-bottom: 10px;">Transaction Details (${details.length} entries)</h3>
      <table class="details-table">
        <thead>
          <tr>
            <th>Type</th>
            <th>Date</th>
            <th>Reference</th>
            <th>Description</th>
            <th>Amount (GMD)</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${details.map(row => {
            const date = new Date(row.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
            const rowClass = row.type === 'sale' ? 'sale-row' : row.type === 'payment' ? 'payment-row' : 'expense-row';
            const amountColor = row.type === 'expense' ? '#ef4444' : '#22c55e';
            const amountSign = row.type === 'expense' ? '-' : '+';
            return `
              <tr class="${rowClass}">
                <td>${row.type.toUpperCase()}</td>
                <td>${date}</td>
                <td>${row.reference}</td>
                <td>${row.description}</td>
                <td class="amount" style="color: ${amountColor}">${amountSign}${row.amount.toFixed(2)}</td>
                <td>${row.status || ''}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>

      <div class="footer">
        <p>This is an automatically generated settlements report from Jallow's Fruits Business Management System</p>
        <p>Report ID: SET-${Date.now()}</p>
      </div>
    </body>
    </html>
  `;

  const browser = await launchBrowser();
  
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle0" });
    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      margin: { top: "10mm", right: "10mm", bottom: "10mm", left: "10mm" },
    });
    await page.close();
    return Buffer.from(pdf);
  } finally {
    await browser.close();
  }
}

export async function generateReportsPDF(
  type: string,
  period: string,
  exportData: any[]
): Promise<Buffer> {
  const periodLabel = period.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
  const reportTitle = type.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()) + ' Report';
  const generatedDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

  let tableContent = "";
  if (Array.isArray(exportData) && exportData.length > 0) {
    const headers = Object.keys(exportData[0]);
    const headerRow = headers.map(h => `<th>${h.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}</th>`).join('');
    const dataRows = exportData.map(row => 
      `<tr>${headers.map(h => {
        const val = row[h];
        const isNumber = typeof val === 'number';
        return `<td class="${isNumber ? 'amount' : ''}">${isNumber ? val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : (val || '-')}</td>`;
      }).join('')}</tr>`
    ).join('');
    tableContent = `
      <table class="data-table">
        <thead><tr>${headerRow}</tr></thead>
        <tbody>${dataRows}</tbody>
      </table>
    `;
  } else {
    tableContent = '<p class="no-data">No data available for this period.</p>';
  }

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>${reportTitle} - Jallow's Fruits</title>
      <meta charset="utf-8">
      <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: Arial, sans-serif; padding: 20px; color: #333; line-height: 1.5; font-size: 12px; }
        .header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 20px; padding-bottom: 15px; border-bottom: 2px solid #22c55e; }
        .company-info { display: flex; align-items: flex-start; gap: 15px; }
        .company-info img { width: 60px; height: 60px; border-radius: 8px; object-fit: cover; }
        .company-info h1 { color: #22c55e; font-size: 20px; margin-bottom: 5px; }
        .company-info p { color: #666; font-size: 11px; margin: 2px 0; }
        .report-info { text-align: right; }
        .report-info h2 { font-size: 18px; color: #333; margin-bottom: 5px; }
        .report-info p { font-size: 11px; color: #666; margin: 2px 0; }
        .data-table { width: 100%; border-collapse: collapse; margin-top: 15px; font-size: 11px; }
        .data-table th { background: #f8f9fa; padding: 8px; text-align: left; font-size: 10px; text-transform: uppercase; color: #666; border-bottom: 2px solid #eee; }
        .data-table td { padding: 8px; border-bottom: 1px solid #eee; }
        .data-table .amount { text-align: right; font-weight: 500; }
        .no-data { text-align: center; padding: 40px; color: #666; font-style: italic; }
        .footer { margin-top: 30px; padding-top: 15px; border-top: 1px solid #eee; text-align: center; color: #999; font-size: 10px; }
      </style>
    </head>
    <body>
      <div class="header">
        <div class="company-info">
          ${logoBase64 ? `<img src="${logoBase64}" alt="Jallow's Fruits" />` : ""}
          <div>
            <h1>Jallow's Fruits</h1>
            <p>Quality Fresh Produce</p>
            <p>SereKunda, The Gambia</p>
            <p>Tel: +220 7053641 / 2636118</p>
          </div>
        </div>
        <div class="report-info">
          <h2>${reportTitle.toUpperCase()}</h2>
          <p>Period: ${periodLabel}</p>
          <p>Generated: ${generatedDate}</p>
        </div>
      </div>
      ${tableContent}
      <div class="footer">
        <p>Generated by Jallow's Fruits Business Management System</p>
        <p>This is an automated report. Please contact us for any discrepancies.</p>
      </div>
    </body>
    </html>
  `;

  const browser = await launchBrowser();
  
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle0" });
    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      margin: { top: "10mm", right: "10mm", bottom: "10mm", left: "10mm" },
    });
    await page.close();
    return Buffer.from(pdf);
  } finally {
    await browser.close();
  }
}
