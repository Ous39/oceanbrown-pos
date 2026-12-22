import { db } from "./db";
import { users, products, customers, suppliers, currencyRates, settings } from "@shared/schema";
import bcrypt from "bcrypt";
import { eq } from "drizzle-orm";

export async function seedDatabase() {

  try {
    const existingAdmin = await db.select().from(users).where(eq(users.email, "admin@jallowsfruits.gm"));
    
    if (existingAdmin.length === 0) {
      const hashedPassword = await bcrypt.hash("RoleBack123", 10);
      await db.insert(users).values({
        email: "back@jallowsfruits.gm",
        password: hashedPassword,
        firstName: "Back",
        lastName: "Deck",
        role: "back_desk",
        isActive: true,
      });
    }

    const existingEmployee = await db.select().from(users).where(eq(users.email, "employee@jallowsfruits.gm"));
    if (existingEmployee.length === 0) {
      const hashedPassword = await bcrypt.hash("employee123", 10);
      await db.insert(users).values({
        email: "employee@jallowsfruits.gm",
        password: hashedPassword,
        firstName: "Sales",
        lastName: "Staff",
        role: "employee",
        isActive:false,
      });
    }

    const existingProducts = await db.select().from(products);
    if (existingProducts.length === 0) {
      const sampleProducts = [
        { name: "Mangoes (Kent)", sku: "FRT-MNG-001", category: "fruit" as const, unit: "kg", retailPrice: "85.00", wholesalePrice: "70.00", costPrice: "55.00", lowStockThreshold: 50, isActive: true },
        { name: "Oranges (Navel)", sku: "FRT-ORG-001", category: "fruit" as const, unit: "kg", retailPrice: "65.00", wholesalePrice: "50.00", costPrice: "35.00", lowStockThreshold: 100, isActive: true },
        { name: "Bananas (Cavendish)", sku: "FRT-BAN-001", category: "fruit" as const, unit: "kg", retailPrice: "45.00", wholesalePrice: "35.00", costPrice: "25.00", lowStockThreshold: 200, isActive: true },
        { name: "Pineapples", sku: "FRT-PIN-001", category: "fruit" as const, unit: "piece", retailPrice: "120.00", wholesalePrice: "95.00", costPrice: "75.00", lowStockThreshold: 30, isActive: true },
        { name: "Watermelon", sku: "FRT-WTM-001", category: "fruit" as const, unit: "piece", retailPrice: "180.00", wholesalePrice: "140.00", costPrice: "100.00", lowStockThreshold: 20, isActive: true },
        { name: "Papayas", sku: "FRT-PAP-001", category: "fruit" as const, unit: "kg", retailPrice: "75.00", wholesalePrice: "60.00", costPrice: "45.00", lowStockThreshold: 40, isActive: true },
        { name: "Grapes (Red)", sku: "FRT-GRP-001", category: "fruit" as const, unit: "kg", retailPrice: "250.00", wholesalePrice: "200.00", costPrice: "160.00", lowStockThreshold: 25, isActive: true },
        { name: "Apples (Fuji)", sku: "FRT-APL-001", category: "fruit" as const, unit: "kg", retailPrice: "180.00", wholesalePrice: "150.00", costPrice: "120.00", lowStockThreshold: 50, isActive: true },
      ];
      await db.insert(products).values(sampleProducts);
    }

    const existingCustomers = await db.select().from(customers);
    if (existingCustomers.length === 0) {
      const sampleCustomers = [
        { name: "Banjul Fresh Market", type: "wholesale" as const, email: "orders@banjulfresh.gm", phone: "+220 4392847", address: "Banjul Market Square", creditLimit: "500000.00", balance: "0.00" },
        { name: "Ocean Bay Hotel", type: "hotel" as const, email: "purchasing@oceanbay.gm", phone: "+220 4465000", address: "Kololi Beach Road", creditLimit: "750000.00", balance: "0.00" },
        { name: "Kairaba Restaurant", type: "restaurant" as const, email: "kitchen@kairaba.gm", phone: "+220 4392100", address: "Kairaba Avenue", creditLimit: "250000.00", balance: "0.00" },
        { name: "Amadou Jallow", type: "retail" as const, phone: "+220 7123456", address: "Serekunda", creditLimit: "50000.00", balance: "0.00" },
        { name: "Fatou's Grocery", type: "retail" as const, email: "fatou@gmail.com", phone: "+220 7654321", address: "Bakau", creditLimit: "75000.00", balance: "0.00" },
      ];
      await db.insert(customers).values(sampleCustomers);
    }

    const existingSuppliers = await db.select().from(suppliers);
    if (existingSuppliers.length === 0) {
      const sampleSuppliers = [
        { name: "Senegal Fresh Farms", country: "Senegal", contactPerson: "Mamadou Diallo", email: "exports@senegalfresh.sn", phone: "+221 77 123 4567", isActive: true },
        { name: "Ivory Coast Tropicals", country: "Ivory Coast", contactPerson: "Jean Kouassi", email: "sales@ivorycoast-tropicals.ci", phone: "+225 07 891 2345", isActive: true },
        { name: "Ghana Gold Fruits", country: "Ghana", contactPerson: "Kofi Mensah", email: "kofi@ghanagoldfruits.gh", phone: "+233 20 456 7890", isActive: true },
      ];
      await db.insert(suppliers).values(sampleSuppliers);
    }

    const existingRates = await db.select().from(currencyRates);
    if (existingRates.length === 0) {
      const rates = [
        { fromCurrency: "USD", toCurrency: "GMD", rate: "67.50", source: "manual" },
        { fromCurrency: "EUR", toCurrency: "GMD", rate: "73.20", source: "manual" },
        { fromCurrency: "GBP", toCurrency: "GMD", rate: "85.40", source: "manual" },
        { fromCurrency: "XOF", toCurrency: "GMD", rate: "0.11", source: "manual" },
      ];
      await db.insert(currencyRates).values(rates);
    }

    const existingSettings = await db.select().from(settings);
    if (existingSettings.length === 0) {
      const defaultSettings = [
        { key: "company_name", value: "Jallow's Fruits", category: "business" },
        { key: "company_address", value: "Banjul, The Gambia", category: "business" },
        { key: "company_phone", value: "+220 4392847", category: "business" },
        { key: "company_email", value: "info@jallowsfruits.gm", category: "business" },
        { key: "default_currency", value: "GMD", category: "finance" },
        { key: "tax_rate", value: "0", category: "finance" },
        { key: "invoice_prefix", value: "INV", category: "invoicing" },
        { key: "low_stock_alert_threshold", value: "10", category: "inventory" },
      ];
      await db.insert(settings).values(defaultSettings);
    }

  } catch (error) {
    console.error("Error seeding database:", error);
    throw error;
  }
}
