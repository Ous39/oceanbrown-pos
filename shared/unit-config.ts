export type UnitConfigLike = {
  unit?: string | null;
  subUnitName?: string | null;
  subUnitsPerUnit?: string | number | null;
  weightUnit?: string | null;
  weightPerUnit?: string | number | null;
  weightPerSubUnit?: string | number | null;
};

export type SuggestedMethod = {
  methodName: string;
  factor: string;
  retailPrice: string;
  wholesalePrice: string;
  isDefault?: boolean;
};

export const toNumber = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const normalize = (value?: string | null) => (value || '').trim().toLowerCase();
const titleize = (value?: string | null) => {
  const cleaned = (value || '').trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : '';
};

export function getDerivedUnitConfig(config: UnitConfigLike) {
  const unit = normalize(config.unit) || 'unit';
  const subUnitName = normalize(config.subUnitName) || '';
  const subUnitsPerUnit = toNumber(config.subUnitsPerUnit);
  const weightUnit = normalize(config.weightUnit) || '';
  const weightPerUnit = toNumber(config.weightPerUnit);
  const explicitWeightPerSubUnit = toNumber(config.weightPerSubUnit);
  const weightPerSubUnit = explicitWeightPerSubUnit > 0
    ? explicitWeightPerSubUnit
    : subUnitsPerUnit > 0 && weightPerUnit > 0
      ? weightPerUnit / subUnitsPerUnit
      : 0;

  return {
    unit,
    subUnitName,
    subUnitsPerUnit,
    weightUnit,
    weightPerUnit,
    weightPerSubUnit,
  };
}

export function buildUnitSummary(config: UnitConfigLike) {
  const derived = getDerivedUnitConfig(config);
  const parts: string[] = [];
  if (derived.subUnitName && derived.subUnitsPerUnit > 0) {
    parts.push(`1 ${derived.unit} = ${derived.subUnitsPerUnit} ${derived.subUnitName}${derived.subUnitsPerUnit === 1 ? '' : 's'}`);
  }
  if (derived.weightUnit && derived.weightPerUnit > 0) {
    parts.push(`1 ${derived.unit} = ${derived.weightPerUnit} ${derived.weightUnit}`);
  }
  if (derived.subUnitName && derived.weightUnit && derived.weightPerSubUnit > 0) {
    parts.push(`1 ${derived.subUnitName} = ${Number(derived.weightPerSubUnit.toFixed(4))} ${derived.weightUnit}`);
  }
  return parts;
}

export function getMethodFactor(config: UnitConfigLike, methodName?: string | null): number | null {
  const derived = getDerivedUnitConfig(config);
  const method = normalize(methodName);
  if (!method) return null;
  if (method === derived.unit) return 1;
  if (method === `half_${derived.unit}` || method === `half ${derived.unit}`) return 0.5;

  if (derived.subUnitName && derived.subUnitsPerUnit > 0) {
    if (method === derived.subUnitName) return 1 / derived.subUnitsPerUnit;
    if (method === `half_${derived.subUnitName}` || method === `half ${derived.subUnitName}`) {
      return 0.5 / derived.subUnitsPerUnit;
    }
  }

  if (derived.weightUnit && derived.weightPerUnit > 0) {
    if (method === derived.weightUnit) return 1 / derived.weightPerUnit;
    if (method === `half_${derived.weightUnit}` || method === `half ${derived.weightUnit}`) {
      return 0.5 / derived.weightPerUnit;
    }
  }

  return null;
}

export function generateSuggestedMethods(
  config: UnitConfigLike,
  retailPrice: string | number,
  wholesalePrice: string | number,
): SuggestedMethod[] {
  const derived = getDerivedUnitConfig(config);
  const retailBase = toNumber(retailPrice);
  const wholesaleBase = toNumber(wholesalePrice);

  const factorToPrice = (factor: number) => ({
    retailPrice: (retailBase * factor).toFixed(2),
    wholesalePrice: (wholesaleBase * factor).toFixed(2),
  });

  const suggestions: SuggestedMethod[] = [];
  const addMethod = (methodName: string, factor: number, isDefault = false) => {
    if (!methodName || factor <= 0) return;
    if (suggestions.some((item) => normalize(item.methodName) === normalize(methodName))) return;
    const prices = factorToPrice(factor);
    suggestions.push({
      methodName,
      factor: factor.toFixed(4).replace(/\.?0+$/, ''),
      retailPrice: prices.retailPrice,
      wholesalePrice: prices.wholesalePrice,
      isDefault,
    });
  };

  addMethod(derived.unit, 1, true);
  addMethod(`half_${derived.unit}`, 0.5);

  if (derived.subUnitName && derived.subUnitsPerUnit > 0) {
    const subFactor = 1 / derived.subUnitsPerUnit;
    addMethod(derived.subUnitName, subFactor);
    addMethod(`half_${derived.subUnitName}`, subFactor / 2);
  }

  if (derived.weightUnit && derived.weightPerUnit > 0) {
    const weightFactor = 1 / derived.weightPerUnit;
    addMethod(derived.weightUnit, weightFactor);
    addMethod(`half_${derived.weightUnit}`, weightFactor / 2);
  }

  return suggestions;
}

export function formatStockWithConversions(quantity: number, config: UnitConfigLike) {
  const derived = getDerivedUnitConfig(config);
  const parts = [`${Number(quantity.toFixed(4))} ${titleize(derived.unit) || 'Unit'}`];
  if (derived.subUnitName && derived.subUnitsPerUnit > 0) {
    parts.push(`${Number((quantity * derived.subUnitsPerUnit).toFixed(4))} ${titleize(derived.subUnitName)}`);
  }
  if (derived.weightUnit && derived.weightPerUnit > 0) {
    parts.push(`${Number((quantity * derived.weightPerUnit).toFixed(4))} ${titleize(derived.weightUnit)}`);
  }
  return parts.join(' • ');
}


export function resolveMethodFactor(config: UnitConfigLike, methodName?: string | null, fallback?: string | number | null): number {
  const derived = getMethodFactor(config, methodName);
  if (derived && derived > 0) return derived;
  const parsedFallback = toNumber(fallback);
  return parsedFallback > 0 ? parsedFallback : 1;
}

export function resolveMethodFactorFromProduct(product: UnitConfigLike & { unit?: string | null }, methodName?: string | null, fallback?: string | number | null): number {
  return resolveMethodFactor({
    unit: product.unit,
    subUnitName: product.subUnitName,
    subUnitsPerUnit: product.subUnitsPerUnit,
    weightUnit: product.weightUnit,
    weightPerUnit: product.weightPerUnit,
    weightPerSubUnit: product.weightPerSubUnit,
  }, methodName, fallback);
}
