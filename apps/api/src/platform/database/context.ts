declare const transactionBrand: unique symbol;
/** Opaque, scoped handle; only the platform can resolve its connection. */
export interface OperationContext {
  readonly [transactionBrand]: true;
}
