import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation, useParams } from "wouter";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  ArrowLeft,
  Loader2,
  RefreshCw,
  Copy,
  Info,
  Sparkles,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Badge } from "@/components/ui/badge";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useActionAccess } from "@/lib/action-permissions";
import { ImageUploader } from "@/components/image-uploader";
import type { Product } from "@shared/schema";
import { buildUnitSummary, generateSuggestedMethods, getDerivedUnitConfig, getMethodFactor } from "@shared/unit-config";

interface ProductPricingMethod {
  methodName: string;
  factor: string;
  retailPrice: string;
  wholesalePrice: string;
  isDefault?: boolean;
}

const positiveMoneyString = (label: string) =>
  z.string().min(1, `${label} is required`).refine((value) => {
    const amount = Number(value);
    return Number.isFinite(amount) && amount >= 0;
  }, `${label} must be a valid positive amount`);

const positiveQuantityString = (label: string, allowEmpty = true) =>
  z.string().optional().refine((value) => {
    if (allowEmpty && (!value || !value.trim())) return true;
    const amount = Number(value);
    return Number.isFinite(amount) && amount > 0;
  }, `${label} must be greater than 0`);

const pricingMethodSchema = z.object({
  methodName: z.string().min(1, "Method name is required"),
  factor: z.string().optional().default("1"),
  retailPrice: positiveMoneyString("Retail price"),
  wholesalePrice: positiveMoneyString("Wholesale price"),
  isDefault: z.boolean().optional(),
});

const productFormSchema = z.object({
  name: z.string().min(1, "Product name is required"),
  sku: z.string().min(1, "SKU is required"),
  category: z.enum(["fruit", "vegetable", "other"]),
  variety: z.string().optional(),
  description: z.string().optional(),
  origin: z.string().optional(),
  retailPrice: positiveMoneyString("Retail price"),
  wholesalePrice: positiveMoneyString("Wholesale price"),
  costPrice: positiveMoneyString("Cost price"),
  unit: z.string().min(1, "Base stock unit is required"),
  subUnitName: z.string().optional(),
  subUnitsPerUnit: positiveQuantityString("Sub units per base unit"),
  weightUnit: z.string().optional(),
  weightPerUnit: positiveQuantityString("Weight per base unit"),
  weightPerSubUnit: positiveQuantityString("Weight per sub unit"),
  lowStockThreshold: z.string().min(1, "Low stock threshold is required").refine((value) => Number.isFinite(Number(value)) && Number(value) >= 0, "Low stock threshold must be 0 or higher"),
  imageUrl: z.string().optional(),
  pricingMethods: z.array(pricingMethodSchema).min(1, "At least one pricing method is required"),
}).superRefine((data, ctx) => {
  const hasSubUnitName = !!data.subUnitName?.trim();
  const hasSubUnitsPerUnit = !!data.subUnitsPerUnit?.trim();
  if (hasSubUnitName !== hasSubUnitsPerUnit) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: hasSubUnitName ? ["subUnitsPerUnit"] : ["subUnitName"],
      message: "Complete both sub unit name and quantity, or leave both empty.",
    });
  }

  if (data.weightUnit?.trim() && !data.weightPerUnit?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["weightPerUnit"],
      message: "Enter the weight per base unit when a weight unit is selected.",
    });
  }

  const methodNames = new Set<string>();
  data.pricingMethods.forEach((method, index) => {
    const normalized = method.methodName.trim().toLowerCase();
    if (methodNames.has(normalized)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pricingMethods", index, "methodName"],
        message: "This pricing method is already added.",
      });
    }
    methodNames.add(normalized);
  });
});

type ProductFormData = z.infer<typeof productFormSchema>;

// Helper function to generate professional SKU
function generateSKU(
  productName: string,
  category: string,
  variety?: string,
  origin?: string
): string {
  const cleanName = productName
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .substring(0, 6);

  const categoryMap: Record<string, string> = {
    fruit: "FRT",
    vegetable: "VEG",
    other: "OTH",
  };
  const categoryCode = categoryMap[category] || "PRO";

  const varietyCode = variety
    ? variety.toUpperCase().replace(/[^A-Z0-9]/g, "").substring(0, 3)
    : "GEN";

  const originCode = origin
    ? origin.toUpperCase().split(/[, ]/)[0].substring(0, 2)
    : "XX";

  const timestamp = Date.now();
  const sequence = (timestamp % 10000).toString().padStart(4, "0");

  return `${categoryCode}-${cleanName.padEnd(6, "X")}-${varietyCode}-${originCode}-${sequence}`;
}

function generateSimpleSKU(productName: string, category: string): string {
  const categoryMap: Record<string, string> = {
    fruit: "FRT",
    vegetable: "VEG",
    other: "OTH",
  };

  const categoryCode = categoryMap[category] || "PRO";

  const nameCode = productName
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .substring(0, 3)
    .padEnd(3, "X");

  const timestamp = Date.now();
  const sequence = (timestamp % 1000).toString().padStart(3, "0");

  return `${categoryCode}-${nameCode}-${sequence}`;
}

export default function ProductFormPage() {
  const [, setLocation] = useLocation();
  const params = useParams<{ id?: string }>();
  const isEditing = !!params.id && params.id !== "new";
  const { toast } = useToast();
  const canEditProducts = useActionAccess("products.edit").canAccess;
  const [skuFormat, setSkuFormat] = useState<"detailed" | "simple">("simple");

  const { data: product, isLoading: isLoadingProduct } = useQuery<Product>({
    queryKey: ["/api/products", params.id],
    enabled: !!isEditing,
  });

  const { data: existingProducts = [] } = useQuery<Product[]>({
    queryKey: ["/api/products"],
  });

  const { data: productPricingMethods = [] } = useQuery<any[]>({
    queryKey: ["/api/products", params.id, "sales-methods"],
    enabled: !!isEditing,
    queryFn: async () => {
      const res = await fetch(`/api/products/${params.id}/sales-methods`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to fetch pricing methods");
      return res.json();
    },
  });

  const form = useForm<ProductFormData>({
    resolver: zodResolver(productFormSchema),
    defaultValues: {
      name: "",
      sku: "",
      category: "fruit",
      variety: "",
      description: "",
      origin: "",
      retailPrice: "",
      wholesalePrice: "",
      costPrice: "",
      unit: "box",
      subUnitName: "crate",
      subUnitsPerUnit: "",
      weightUnit: "kg",
      weightPerUnit: "",
      weightPerSubUnit: "",
      lowStockThreshold: "10",
      imageUrl: "",
      pricingMethods: [
        {
          methodName: "kg",
          factor: "1",
          retailPrice: "",
          wholesalePrice: "",
          isDefault: true,
        },
      ],
    },
  });

  const {
    fields: pricingFields,
    append: appendPricingMethod,
    remove: removePricingMethod,
  } = useFieldArray({
    control: form.control,
    name: "pricingMethods",
  });

  const productName = form.watch("name");
  const category = form.watch("category");
  const variety = form.watch("variety");
  const origin = form.watch("origin");
  const selectedUnit = form.watch("unit");
  const subUnitName = form.watch("subUnitName");
  const subUnitsPerUnit = form.watch("subUnitsPerUnit");
  const weightUnit = form.watch("weightUnit");
  const weightPerUnit = form.watch("weightPerUnit");
  const weightPerSubUnit = form.watch("weightPerSubUnit");
  const watchedPricingMethods = form.watch("pricingMethods");

  const retailPrice = form.watch("retailPrice");
  const wholesalePrice = form.watch("wholesalePrice");

  const methodOptions = useMemo(() => {
    const suggestions = generateSuggestedMethods(
      {
        unit: selectedUnit,
        subUnitName,
        subUnitsPerUnit,
        weightUnit,
        weightPerUnit,
        weightPerSubUnit,
      },
      retailPrice,
      wholesalePrice,
    );

    return suggestions.map((item) => ({
      label: item.methodName,
      value: item.methodName,
      factor: item.factor,
      retailPrice: item.retailPrice,
      wholesalePrice: item.wholesalePrice,
      isDefault: item.isDefault,
    }));
  }, [
    selectedUnit,
    subUnitName,
    subUnitsPerUnit,
    weightUnit,
    weightPerUnit,
    weightPerSubUnit,
    retailPrice,
    wholesalePrice,
  ]);

  const selectedMethodNames =
    watchedPricingMethods?.map((item) => item?.methodName).filter(Boolean) || [];

  const handleMethodSelection = (index: number, methodName: string) => {
    const selected = methodOptions.find((item) => item.value === methodName);
    if (!selected) return;

    form.setValue(`pricingMethods.${index}.methodName`, selected.value, {
      shouldDirty: true,
      shouldValidate: true,
    });

    form.setValue(`pricingMethods.${index}.factor`, selected.factor, {
      shouldDirty: true,
      shouldValidate: true,
    });

    const currentRetail = form.getValues(`pricingMethods.${index}.retailPrice`);
    const currentWholesale = form.getValues(`pricingMethods.${index}.wholesalePrice`);

    if (!currentRetail) {
      form.setValue(`pricingMethods.${index}.retailPrice`, selected.retailPrice || "", {
        shouldDirty: true,
        shouldValidate: true,
      });
    }

    if (!currentWholesale) {
      form.setValue(`pricingMethods.${index}.wholesalePrice`, selected.wholesalePrice || "", {
        shouldDirty: true,
        shouldValidate: true,
      });
    }
  };

  const derivedUnitConfig = useMemo(
    () => getDerivedUnitConfig({
      unit: selectedUnit,
      subUnitName,
      subUnitsPerUnit,
      weightUnit,
      weightPerUnit,
      weightPerSubUnit,
    }),
    [selectedUnit, subUnitName, subUnitsPerUnit, weightUnit, weightPerUnit, weightPerSubUnit],
  );

  const unitSummary = useMemo(
    () => buildUnitSummary({
      unit: selectedUnit,
      subUnitName,
      subUnitsPerUnit,
      weightUnit,
      weightPerUnit,
      weightPerSubUnit,
    }),
    [selectedUnit, subUnitName, subUnitsPerUnit, weightUnit, weightPerUnit, weightPerSubUnit],
  );

  useEffect(() => {
    if (!isEditing && productName && category) {
      const generatedSKU =
        skuFormat === "detailed"
          ? generateSKU(productName, category, variety, origin)
          : generateSimpleSKU(productName, category);
      form.setValue("sku", generatedSKU);
    }
  }, [productName, category, variety, origin, skuFormat, form, isEditing]);

  useEffect(() => {
    if (!isEditing) {
      const methods = form.getValues("pricingMethods");
      if (methods.length === 1 && (!methods[0].methodName || methods[0].methodName === "kg")) {
        form.setValue("pricingMethods.0.methodName", selectedUnit || "kg");
      }
    }
  }, [selectedUnit, form, isEditing]);

  useEffect(() => {
    if (product) {
      form.reset({
        name: product.name,
        sku: product.sku,
        category: product.category,
        variety: product.variety || "",
        description: product.description || "",
        origin: product.origin || "",
        retailPrice: product.retailPrice,
        wholesalePrice: product.wholesalePrice,
        costPrice: product.costPrice,
        unit: product.unit,
        subUnitName: product.subUnitName || "",
        subUnitsPerUnit: product.subUnitsPerUnit || "",
        weightUnit: product.weightUnit || "kg",
        weightPerUnit: product.weightPerUnit || "",
        weightPerSubUnit: product.weightPerSubUnit || "",
        lowStockThreshold: String(product.lowStockThreshold),
        imageUrl: product.imageUrl || "",
        pricingMethods:
          productPricingMethods.length > 0
            ? productPricingMethods.map((method: any) => ({
                methodName: method.methodName,
                factor: method.factor,
                retailPrice: method.retailPrice,
                wholesalePrice: method.wholesalePrice,
                isDefault: method.isDefault,
              }))
            : [
                {
                  methodName: product.unit || "kg",
                  factor: getMethodFactor({ unit: product.unit, subUnitName: product.subUnitName || "", subUnitsPerUnit: product.subUnitsPerUnit || "", weightUnit: product.weightUnit || "kg", weightPerUnit: product.weightPerUnit || "", weightPerSubUnit: product.weightPerSubUnit || "" }, product.unit)?.toString() || "1",
                  retailPrice: product.retailPrice,
                  wholesalePrice: product.wholesalePrice,
                  isDefault: true,
                },
              ],
      });
    }
  }, [product, productPricingMethods, form]);

  const handleRegenerateSKU = () => {
    if (productName && category) {
      const generatedSKU =
        skuFormat === "detailed"
          ? generateSKU(productName, category, variety, origin)
          : generateSimpleSKU(productName, category);
      form.setValue("sku", generatedSKU);
      toast({
        title: "SKU regenerated",
        description: "New SKU has been generated",
      });
    } else {
      toast({
        variant: "destructive",
        title: "Cannot generate SKU",
        description: "Please enter product name and category first",
      });
    }
  };

  const handleCopySKU = () => {
    const sku = form.getValues("sku");
    if (sku) {
      navigator.clipboard.writeText(sku);
      toast({
        title: "Copied to clipboard",
        description: "SKU copied",
      });
    }
  };

  const handleChangeSKUFormat = (format: "simple" | "detailed") => {
    setSkuFormat(format);
    if (!isEditing && productName && category) {
      const generatedSKU =
        format === "detailed"
          ? generateSKU(productName, category, variety, origin)
          : generateSimpleSKU(productName, category);
      form.setValue("sku", generatedSKU);
    }
  };

  const validateSKU = (sku: string) => {
    if (!sku) {
      if (productName && category) {
        const generatedSKU =
          skuFormat === "detailed"
            ? generateSKU(productName, category, variety, origin)
            : generateSimpleSKU(productName, category);
        form.setValue("sku", generatedSKU);
        return true;
      }
      return "SKU is required";
    }

    const isDuplicate = existingProducts.some(
      (p) => p.sku === sku && (!isEditing || p.id !== parseInt(params.id!))
    );

    if (isDuplicate) {
      if (!isEditing && productName && category) {
        handleRegenerateSKU();
        return "SKU already existed. Generated a new one.";
      }
      return "SKU already exists. Please use a unique SKU.";
    }

    return true;
  };

  const syncPricingMethodFactors = (methods: ProductPricingMethod[]) => {
    return methods.map((method, index) => {
      const resolvedFactor = getMethodFactor(
        {
          unit: selectedUnit,
          subUnitName,
          subUnitsPerUnit,
          weightUnit,
          weightPerUnit,
          weightPerSubUnit,
        },
        method.methodName,
      );

      return {
        ...method,
        factor: (resolvedFactor ?? Number(method.factor || 1)).toString(),
        isDefault: !!method.isDefault,
      };
    });
  };

  useEffect(() => {
    const currentMethods = form.getValues("pricingMethods") || [];
    if (!currentMethods.length) return;

    const nextMethods = syncPricingMethodFactors(currentMethods);
    const changed = JSON.stringify(currentMethods.map((m) => [m.methodName, m.factor])) !== JSON.stringify(nextMethods.map((m) => [m.methodName, m.factor]));
    if (changed) {
      form.setValue("pricingMethods", nextMethods, { shouldDirty: true });
    }
  }, [selectedUnit, subUnitName, subUnitsPerUnit, weightUnit, weightPerUnit, weightPerSubUnit, JSON.stringify((watchedPricingMethods || []).map((method) => method?.methodName))]);

  const generatePricingMethodsFromStructure = () => {
    const suggestedMethods = generateSuggestedMethods(
      {
        unit: selectedUnit,
        subUnitName,
        subUnitsPerUnit,
        weightUnit,
        weightPerUnit,
        weightPerSubUnit,
      },
      retailPrice,
      wholesalePrice,
    );

    if (suggestedMethods.length === 0) {
      toast({
        variant: "destructive",
        title: "Unable to generate methods",
        description: "Complete the stock structure first.",
      });
      return;
    }

    form.setValue("pricingMethods", syncPricingMethodFactors(suggestedMethods), {
      shouldDirty: true,
      shouldValidate: true,
    });

    if (derivedUnitConfig.subUnitsPerUnit > 0 && derivedUnitConfig.weightPerUnit > 0) {
      form.setValue(
        "weightPerSubUnit",
        derivedUnitConfig.weightPerSubUnit.toFixed(4).replace(/\.?0+$/, ""),
        { shouldDirty: true },
      );
    }

    toast({
      title: "Pricing methods generated",
      description: "Methods now match your box, crate, and weight conversions.",
    });
  };

  const normalizeProductPayload = (data: ProductFormData) => ({
    ...data,
    subUnitName: data.subUnitName?.trim() || undefined,
    subUnitsPerUnit: data.subUnitsPerUnit?.trim() || undefined,
    weightUnit: data.weightUnit?.trim() || undefined,
    weightPerUnit: data.weightPerUnit?.trim() || undefined,
    weightPerSubUnit:
      data.weightPerSubUnit?.trim() ||
      (derivedUnitConfig.weightPerSubUnit > 0
        ? derivedUnitConfig.weightPerSubUnit.toFixed(4).replace(/\.?0+$/, "")
        : undefined),
  });

  const createMutation = useMutation({
    mutationFn: async (data: ProductFormData) => {
      if (!data.sku && data.name && data.category) {
        data.sku =
          skuFormat === "detailed"
            ? generateSKU(data.name, data.category, data.variety, data.origin)
            : generateSimpleSKU(data.name, data.category);
      }

      const normalizedData = normalizeProductPayload(data);
      const { pricingMethods, ...productData } = normalizedData;

      const res = await apiRequest("POST", "/api/products", {
        ...productData,
        lowStockThreshold: Math.max(0, Number(data.lowStockThreshold || 0)),
      });

      const createdProduct = await res.json();

      await apiRequest("PUT", `/api/products/${createdProduct.id}/sales-methods`, {
        methods: syncPricingMethodFactors(pricingMethods as ProductPricingMethod[]),
      });

      return createdProduct;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/products"] });
      toast({
        title: "Product created successfully",
        description: `Product with SKU ${data.sku} has been added`,
      });
      setLocation("/products");
    },
    onError: (error: any) => {
      if (error.message.includes("SKU already exists")) {
        toast({
          variant: "destructive",
          title: "SKU already exists",
          description: "Auto-generating a new SKU...",
        });
        handleRegenerateSKU();
      } else {
        toast({
          variant: "destructive",
          title: "Failed to create product",
          description: error.message,
        });
      }
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (data: ProductFormData) => {
      const normalizedData = normalizeProductPayload(data);
      const { pricingMethods, ...productData } = normalizedData;

      const res = await apiRequest("PATCH", `/api/products/${params.id}`, {
        ...productData,
        lowStockThreshold: Math.max(0, Number(data.lowStockThreshold || 0)),
      });

      const updatedProduct = await res.json();

      await apiRequest("PUT", `/api/products/${params.id}/sales-methods`, {
        methods: syncPricingMethodFactors(pricingMethods as ProductPricingMethod[]),
      });

      return updatedProduct;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/products"] });
      queryClient.invalidateQueries({ queryKey: ["/api/products", params.id, "sales-methods"] });
      toast({ title: "Product updated successfully" });
      setLocation("/products");
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to update product",
        description: error.message,
      });
    },
  });

  const onSubmit = (data: ProductFormData) => {
    if (!data.sku && data.name && data.category) {
      data.sku =
        skuFormat === "detailed"
          ? generateSKU(data.name, data.category, data.variety, data.origin)
          : generateSimpleSKU(data.name, data.category);
    }

    const skuValidation = validateSKU(data.sku);
    if (skuValidation !== true && !String(skuValidation).includes("Generated a new one")) {
      toast({
        variant: "destructive",
        title: "Invalid SKU",
        description: String(skuValidation),
      });
      return;
    }

    const methods = data.pricingMethods || [];
    const firstDefaultIndex = methods.findIndex((m) => !!m.isDefault);
    if (firstDefaultIndex === -1 && methods.length > 0) {
      methods[0].isDefault = true;
    } else if (firstDefaultIndex >= 0) {
      methods.forEach((method, index) => {
        method.isDefault = index === firstDefaultIndex;
      });
    }

    const defaultCount = methods.filter((m) => !!m.isDefault).length;

    if (defaultCount > 1) {
      toast({
        variant: "destructive",
        title: "Invalid pricing methods",
        description: "Only one pricing method can be default",
      });
      return;
    }

    if (isEditing) {
      updateMutation.mutate(data);
    } else {
      createMutation.mutate(data);
    }
  };

  const isPending = createMutation.isPending || updateMutation.isPending;

  if (isEditing && isLoadingProduct) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setLocation("/products")}
          data-testid="button-back"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {isEditing ? "Edit Product" : "Add New Product"}
          </h1>
          <p className="text-muted-foreground">
            {isEditing ? "Update product information" : "Add a new product to your catalog"}
          </p>
        </div>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  Basic Information
                  {!isEditing && (
                    <Badge variant="outline" className="flex items-center gap-1">
                      <Sparkles className="h-3 w-3" />
                      Auto SKU
                    </Badge>
                  )}
                </CardTitle>
              </CardHeader>

              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Product Name *</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="e.g., Valencia Oranges"
                          data-testid="input-product-name"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <FormLabel className="text-sm font-medium">SKU Settings</FormLabel>
                    {!isEditing && (
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-1">
                            <span className="text-sm font-medium text-green-600">
                              Auto-generated
                            </span>
                          </div>
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Info className="h-4 w-4 text-muted-foreground cursor-help" />
                              </TooltipTrigger>
                              <TooltipContent>
                                <p className="text-sm">
                                  SKU is automatically generated based on product details
                                </p>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        </div>
                      </div>
                    )}
                  </div>

                  {!isEditing && (
                    <div className="grid grid-cols-2 gap-2 mb-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={skuFormat === "simple" ? "default" : "outline"}
                        onClick={() => handleChangeSKUFormat("simple")}
                        className="text-xs"
                      >
                        Simple Format
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={skuFormat === "detailed" ? "default" : "outline"}
                        onClick={() => handleChangeSKUFormat("detailed")}
                        className="text-xs"
                      >
                        Detailed Format
                      </Button>
                    </div>
                  )}

                  <FormField
                    control={form.control}
                    name="sku"
                    render={({ field }) => (
                      <FormItem>
                        <div className="flex gap-2">
                          <FormControl>
                            <Input
                              placeholder={
                                skuFormat === "simple"
                                  ? "e.g., FRT-APP-042"
                                  : "e.g., FRT-APPLE-GLD-US-0421"
                              }
                              data-testid="input-sku"
                              {...field}
                              readOnly={!isEditing}
                              className={`font-mono ${
                                !isEditing ? "bg-muted/50 cursor-not-allowed" : "bg-background"
                              }`}
                            />
                          </FormControl>

                          {!isEditing && productName && (
                            <Button
                              type="button"
                              size="icon"
                              variant="outline"
                              onClick={handleRegenerateSKU}
                              title="Regenerate SKU"
                            >
                              <RefreshCw className="h-4 w-4" />
                            </Button>
                          )}

                          {field.value && (
                            <Button
                              type="button"
                              size="icon"
                              variant="outline"
                              onClick={handleCopySKU}
                              title="Copy to clipboard"
                            >
                              <Copy className="h-4 w-4" />
                            </Button>
                          )}
                        </div>

                        <div className="flex items-center justify-between">
                          <FormDescription>
                            {isEditing
                              ? "SKU cannot be changed after creation"
                              : skuFormat === "simple"
                                ? "Format: CAT-NAM-SEQ (e.g., FRT-APP-042)"
                                : "Format: CAT-NAME-VAR-OR-SEQ (e.g., FRT-APPLE-GLD-US-0421)"}
                          </FormDescription>
                          {field.value && (
                            <Badge variant="outline" className="text-xs font-mono">
                              {field.value}
                            </Badge>
                          )}
                        </div>

                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="category"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Category *</FormLabel>
                        <Select onValueChange={field.onChange} defaultValue={field.value} value={field.value}>
                          <FormControl>
                            <SelectTrigger data-testid="select-category">
                              <SelectValue placeholder="Select category" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="fruit">Fruit</SelectItem>
                            <SelectItem value="vegetable">Vegetable</SelectItem>
                            <SelectItem value="other">Other</SelectItem>
                          </SelectContent>
                        </Select>
                        {!isEditing && <FormDescription>Affects SKU generation</FormDescription>}
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="unit"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Base Stock Unit *</FormLabel>
                        <Select onValueChange={field.onChange} defaultValue={field.value} value={field.value}>
                          <FormControl>
                            <SelectTrigger data-testid="select-unit">
                              <SelectValue placeholder="Select unit" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="kg">Kilogram (kg)</SelectItem>
                            <SelectItem value="piece">Piece</SelectItem>
                            <SelectItem value="box">Box</SelectItem>
                            <SelectItem value="bag">Bag</SelectItem>
                            <SelectItem value="crate">Crate</SelectItem>
                            <SelectItem value="dozen">Dozen</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormDescription>
                          This is the stock unit used in inventory deduction
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <Card className="border-dashed">
                  <CardHeader>
                    <CardTitle className="text-base">Stock Structure</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-4 md:grid-cols-2">
                      <FormField
                        control={form.control}
                        name="subUnitName"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Sub Unit</FormLabel>
                            <FormControl>
                              <Input placeholder="e.g., crate" {...field} />
                            </FormControl>
                            <FormDescription>Optional pack level inside one {selectedUnit || 'unit'}.</FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="subUnitsPerUnit"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{subUnitName || 'Sub units'} per {selectedUnit || 'unit'}</FormLabel>
                            <FormControl>
                              <Input type="number" min="0" step="0.01" placeholder="e.g., 5" {...field} />
                            </FormControl>
                            <FormDescription>Example: 1 box = 5 crates.</FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="weightUnit"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Weight Unit</FormLabel>
                            <Select onValueChange={field.onChange} defaultValue={field.value} value={field.value || undefined}>
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Select weight unit" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="kg">Kilogram (kg)</SelectItem>
                                <SelectItem value="g">Gram (g)</SelectItem>
                                <SelectItem value="lb">Pound (lb)</SelectItem>
                              </SelectContent>
                            </Select>
                            <FormDescription>Optional weight conversion for the base stock unit.</FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="weightPerUnit"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{weightUnit || 'Weight'} per {selectedUnit || 'unit'}</FormLabel>
                            <FormControl>
                              <Input type="number" min="0" step="0.01" placeholder="e.g., 20" {...field} />
                            </FormControl>
                            <FormDescription>Example: 1 box = 20 kg total.</FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    {unitSummary.length > 0 && (
                      <div className="rounded-lg border bg-muted/30 p-3 text-sm space-y-1">
                        <p className="font-medium">Conversion summary</p>
                        {unitSummary.map((item) => (
                          <p key={item} className="text-muted-foreground">{item}</p>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <FormField
                  control={form.control}
                  name="variety"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Variety
                        {!isEditing && skuFormat === "detailed" && (
                          <span className="text-xs text-muted-foreground ml-1">(affects SKU)</span>
                        )}
                      </FormLabel>
                      <FormControl>
                        <Input
                          placeholder="e.g., Navel, Satsuma"
                          data-testid="input-variety"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="origin"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Origin
                        {!isEditing && skuFormat === "detailed" && (
                          <span className="text-xs text-muted-foreground ml-1">(affects SKU)</span>
                        )}
                      </FormLabel>
                      <FormControl>
                        <Input
                          placeholder="e.g., Spain, Morocco"
                          data-testid="input-origin"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Description</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder="Product description..."
                          className="resize-none min-h-[100px]"
                          data-testid="input-description"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Pricing</CardTitle>
                </CardHeader>

                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name="costPrice"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Cost Price (GMD) *</FormLabel>
                        <FormControl>
                          <div className="relative">
                            <Input
                              type="number"
                              step="0.01"
                              placeholder="0.00"
                              data-testid="input-cost-price"
                              className="pr-12"
                              {...field}
                            />
                            <div className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                              GMD
                            </div>
                          </div>
                        </FormControl>
                        <FormDescription>Purchase cost per base unit</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="retailPrice"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Retail Price (GMD) *</FormLabel>
                        <FormControl>
                          <div className="relative">
                            <Input
                              type="number"
                              step="0.01"
                              placeholder="0.00"
                              data-testid="input-retail-price"
                              className="pr-12"
                              {...field}
                            />
                            <div className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                              GMD
                            </div>
                          </div>
                        </FormControl>
                        <FormDescription>Default retail price for base unit</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="wholesalePrice"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Wholesale Price (GMD) *</FormLabel>
                        <FormControl>
                          <div className="relative">
                            <Input
                              type="number"
                              step="0.01"
                              placeholder="0.00"
                              data-testid="input-wholesale-price"
                              className="pr-12"
                              {...field}
                            />
                            <div className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                              GMD
                            </div>
                          </div>
                        </FormControl>
                        <FormDescription>Default wholesale price for base unit</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <div className="pt-4">
                    <div className="mb-3 flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <h3 className="font-medium">Pricing Methods</h3>
                        <p className="text-sm text-muted-foreground">
                          Define how this product can be sold. Conversion is calculated automatically from your box, crate, and kg structure.
                        </p>
                      </div>

                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={generatePricingMethodsFromStructure}
                        >
                          <Sparkles className="mr-1 h-4 w-4" />
                          Generate from Structure
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            appendPricingMethod({
                              methodName: "",
                              factor: "1",
                              retailPrice: retailPrice || "",
                              wholesalePrice: wholesalePrice || "",
                              isDefault: false,
                            })
                          }
                        >
                          <Plus className="mr-1 h-4 w-4" />
                          Add Method
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-4">
                      {pricingFields.map((field, index) => (
                        <div key={field.id} className="rounded-lg border p-4 space-y-4">
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-medium">Method {index + 1}</span>
                            {pricingFields.length > 1 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => removePricingMethod(index)}
                                className="text-destructive"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </div>

                          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                            <FormField
                              control={form.control}
                              name={`pricingMethods.${index}.methodName`}
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Method Name</FormLabel>
                                  <Select
                                    value={field.value || ""}
                                    onValueChange={(value) => handleMethodSelection(index, value)}
                                  >
                                    <FormControl>
                                      <SelectTrigger>
                                        <SelectValue placeholder="Select method from conversion summary" />
                                      </SelectTrigger>
                                    </FormControl>
                                    <SelectContent>
                                      {methodOptions
                                        .filter((option) => {
                                          const currentValue = field.value;
                                          return option.value === currentValue || !selectedMethodNames.includes(option.value);
                                        })
                                        .map((option) => (
                                          <SelectItem key={option.value} value={option.value}>
                                            {option.label}
                                          </SelectItem>
                                        ))}
                                    </SelectContent>
                                  </Select>
                                  <FormDescription>
                                    Methods come from the product conversion setup automatically.
                                  </FormDescription>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            <FormField
                              control={form.control}
                              name={`pricingMethods.${index}.retailPrice`}
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Retail Price</FormLabel>
                                  <FormControl>
                                    <Input type="number" step="0.01" placeholder="0.00" {...field} />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            <FormField
                              control={form.control}
                              name={`pricingMethods.${index}.wholesalePrice`}
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Wholesale Price</FormLabel>
                                  <FormControl>
                                    <Input type="number" step="0.01" placeholder="0.00" {...field} />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                          </div>

                          <FormField
                            control={form.control}
                            name={`pricingMethods.${index}.isDefault`}
                            render={({ field }) => (
                              <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3">
                                <div className="space-y-0.5">
                                  <FormLabel className="text-sm font-medium">Default Method</FormLabel>
                                  <p className="text-xs text-muted-foreground">
                                    This will be selected first on the sales page.
                                  </p>
                                </div>
                                <FormControl>
                                  <input
                                    type="checkbox"
                                    checked={!!field.value}
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      const methods = form.getValues("pricingMethods").map((method, i) => ({
                                        ...method,
                                        isDefault: i === index ? checked : false,
                                      }));
                                      form.setValue("pricingMethods", methods, {
                                        shouldDirty: true,
                                        shouldValidate: true,
                                      });
                                    }}
                                    className="h-4 w-4"
                                  />
                                </FormControl>
                              </FormItem>
                            )}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Inventory Settings</CardTitle>
                </CardHeader>

                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name="lowStockThreshold"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Low Stock Threshold *</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            placeholder="10"
                            data-testid="input-low-stock"
                            {...field}
                          />
                        </FormControl>
                        <FormDescription>
                          Alert when stock falls below this level
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="imageUrl"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Product Image</FormLabel>
                        <ImageUploader
                          value={field.value}
                          onChange={field.onChange}
                          productId={isEditing ? params.id : undefined}
                        />
                        <FormControl>
                          <Input
                            placeholder="Or paste image URL..."
                            data-testid="input-image-url"
                            {...field}
                          />
                        </FormControl>
                        <FormDescription>Upload an image or paste a URL</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </CardContent>
              </Card>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <div className="text-sm text-muted-foreground">
              {!isEditing ? (
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4" />
                  SKU will be auto-generated based on product details
                </div>
              ) : (
                "SKU cannot be modified after creation"
              )}
            </div>

            <div className="flex items-center gap-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setLocation("/products")}
                disabled={isPending}
              >
                Cancel
              </Button>

              <Button type="submit" disabled={!canEditProducts || isPending} data-testid="button-submit-product">
                {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {isEditing ? "Update Product" : "Create Product"}
              </Button>
            </div>
          </div>
        </form>
      </Form>
    </div>
  );
}