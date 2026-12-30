import type { Driver } from "@/types/driver";

const round = (amount: number) => Math.round(amount * 100) / 100;

/** Loans given to a driver, what the salary months took back, and what is left. */
export function getDriverLoan(driver: Pick<Driver, "loans" | "monthPay">) {
  const given = round((driver.loans ?? []).reduce((total, loan) => total + loan.amount, 0));
  const deducted = round(
    Object.values(driver.monthPay ?? {}).reduce((total, month) => total + month.loanDeduction, 0)
  );
  return { given, deducted, left: round(given - deducted) };
}
