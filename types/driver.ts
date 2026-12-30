export interface DriverLoan {
  id: string;
  amount: number;
  /** YYYY-MM-DD */
  date: string;
  note: string;
  addedBy: string;
}

/** What was entered for one month while taking the salary report. */
export interface DriverMonthPay {
  allowance: number;
  loanDeduction: number;
  updatedBy: string;
}

export interface Driver {
  id?: string;
  name: string;
  /** 10 digits, as in the truck details of Transport; "" when it is not known. */
  phone: string;
  /** Rupees per month. */
  monthlySalary: number;
  loans?: DriverLoan[];
  /** By month (YYYY-MM). What is left of the loans follows from both, see getDriverLoan(). */
  monthPay?: Record<string, DriverMonthPay>;
}
