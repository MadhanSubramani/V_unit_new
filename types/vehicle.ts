export interface Vehicle {
  id?: string;
  vehicleNo: string;
  /** e.g. Trailer. The type, year and make are optional and empty when not known. */
  vehicleType?: string;
  /** Model year, 4 digits. */
  year?: string;
  make?: string;
  /** Empty for our own vehicle. */
  supplierName: string;
  /** 10 digits, or empty. */
  supplierPhone: string;
}
