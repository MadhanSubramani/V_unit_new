import { jsPDF } from "jspdf";
import { loadRasterImageDataUrl } from "@/lib/freightForward/generateProformaPdf";
import {
  getConsigneeBill,
  type BookingTrip,
  type ConsigneeReportRow,
} from "@/lib/import/bookingReports";
import type { Kyc } from "@/types/kyc";

/** V Unit, which bills the transport; not V Unit Logistics India of the freight certificate. */
const ISSUER = {
  name: "V Unit",
  contact:
    "No 77/1 East Madha Church Street, Royapuram, Chennai- 600013, TN, IN. MOBILE: +91 93459 49513. GST: 33AANFV7830L2ZL",
  hsn: "996713",
  bank: [
    "ACCOUNT NAME: VUNIT",
    "ACCOUNT NUMBER: 6511858666",
    "IFSC : KKBK0008507",
    "BRANCH NAME : PARRYS BRANCH",
  ],
};

export type ConsigneeInvoice = {
  row: ConsigneeReportRow;
  kyc?: Kyc;
  received: number;
};

/** The same for every invoice of the PDF. Dates are YYYY-MM-DD. */
export type ConsigneeInvoiceTerms = {
  date: string;
  dueDate: string;
  gstPercent: number;
  tdsPercent: number;
};

const LEFT = 28;
const RIGHT = 567;
const BOTTOM = 800;
/** Left edges of S.No, Description, Particulars, Rate, Qty and Amount, then the right edge. */
const EDGES = [LEFT, 62, 242, 361, 429, 480, RIGHT];
const TITLES = ["S.NO:", "DESCRIPTION", "PARTICULARS", "RATE", "QTY", "AMOUNT\nEXCL. VAT"];
const LINE = 8;
const ROW_HEIGHT = 56;
const SUMMARY_ROW = 10.5;

const slashed = (day: string) => day.split("-").reverse().join("/");
/** 20000, 20972.4 */
const plain = (value: number) => String(Math.round(value * 100) / 100);

/**
 * Tax invoice of the trips of each paying customer, a new page for each. It goes to the
 * customer, so supplier freight, driver advance and our balance must stay out of it.
 */
export async function generateConsigneePdf(
  invoices: ConsigneeInvoice[],
  { date, dueDate, gstPercent, tdsPercent }: ConsigneeInvoiceTerms,
  fileName: string
) {
  const logo = await loadRasterImageDataUrl("/v-unit-invoice-logo.png");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  let y = 0;

  const style = (weight: "bold" | "normal", size: number) => {
    doc.setFont("helvetica", weight);
    doc.setFontSize(size);
  };
  const wrap = (text: string, width: number): string[] => doc.splitTextToSize(text, width);
  const middle = (column: number) => (EDGES[column] + EDGES[column + 1]) / 2;
  const blueBand = (x: number, top: number, width: number, height: number) => {
    doc.setFillColor(189, 215, 238);
    doc.rect(x, top, width, height, "FD");
  };

  const pageHead = () => {
    doc.setDrawColor(0);
    doc.setLineWidth(0.7);
    doc.addImage(logo, "PNG", 231, 31, 130, 54.5);
    style("bold", 8);
    doc.text("HSN CODE :", 510, 38, { align: "right" });
    style("normal", 8);
    doc.text(ISSUER.hsn, 513, 38);
    doc.text(ISSUER.contact, (LEFT + RIGHT) / 2, 106, { align: "center" });
    y = 118;
  };

  const billTo = ({ row, kyc }: ConsigneeInvoice) => {
    const split = 276;
    style("normal", 8);
    const lines = [
      ...wrap(row.name, split - LEFT - 8),
      ...wrap((kyc?.billingAddress ?? "").trim(), split - LEFT - 8).filter(Boolean),
      `GST: ${kyc?.gstin ?? ""}`,
    ];
    const height = Math.max(57, 12 + lines.length * 9 + 8);
    blueBand(LEFT, y, split - LEFT, 12);
    blueBand(split, y, RIGHT - split, 12);
    doc.rect(LEFT, y, split - LEFT, height);
    doc.rect(split, y, RIGHT - split, height);
    lines.forEach((line, index) => doc.text(line, LEFT + 4, y + 22 + index * 9));
    [
      ["DATE", slashed(date)],
      ["DUE DATE", slashed(dueDate)],
    ].forEach(([label, value], index) => {
      doc.text(label, split + 3, y + 22 + index * 9);
      doc.text(`: ${value}`, split + 55, y + 22 + index * 9);
    });
    style("bold", 9);
    doc.text("BILL TO:", LEFT + 4, y + 9);
    style("bold", 12);
    doc.text("TAX INVOICE", (split + RIGHT) / 2, y + 10, { align: "center" });
    y += height + 12;
  };

  const tableHead = () => {
    TITLES.forEach((title, column) => {
      blueBand(EDGES[column], y, EDGES[column + 1] - EDGES[column], 17);
      const lines = title.split("\n");
      style("bold", lines.length > 1 ? 7 : 8);
      doc.text(lines, middle(column), y + (lines.length > 1 ? 7 : 11), { align: "center" });
    });
    y += 17;
  };

  const newPage = () => {
    doc.addPage();
    pageHead();
  };

  const tripRow = ({ booking, jobNo, amounts }: BookingTrip, index: number) => {
    style("normal", 7);
    const width = EDGES[2] - EDGES[1] - 6;
    const lines = [
      ...wrap(`JOB NO: ${jobNo}`, width),
      ...wrap(`TRAILER NO: ${booking.vehicleNo}`, width),
      ...wrap(`FROM: ${booking.pickupAddress}  TO: ${booking.dropAddress}`, width),
      "",
      ...wrap(`CONSIGNEE: ${booking.consignee}`, width),
      ...wrap(`CONTAINER NO: ${booking.containerNumber}`, width),
    ];
    const height = Math.max(ROW_HEIGHT, lines.length * LINE + 6);
    if (y + height > BOTTOM) {
      newPage();
      tableHead();
      style("normal", 7);
    }
    EDGES.slice(0, -1).forEach((x, column) => doc.rect(x, y, EDGES[column + 1] - x, height));
    const top = y + (height - lines.length * LINE) / 2 + 6;
    lines.forEach((line, at) => doc.text(line, EDGES[1] + 3, top + at * LINE));
    const center = y + height / 2 + 2.5;
    const amount = plain(amounts.customer);
    doc.text(String(index + 1), middle(0), center, { align: "center" });
    doc.text("TRANSPORTATION CHARGES", EDGES[2] + 3, center);
    doc.text(amount, middle(3), center, { align: "center" });
    doc.text("1", middle(4), center, { align: "center" });
    doc.text(amount, middle(5), center, { align: "center" });
    y += height;
  };

  const summary = ({ row, received }: ConsigneeInvoice) => {
    const bill = getConsigneeBill(row.amounts.customer, { gstPercent, tdsPercent, received });
    // The summary and the signature stay together on one page.
    if (y + 170 > BOTTOM) newPage();
    doc.rect(LEFT, y, RIGHT - LEFT, 14.5);
    style("bold", 9);
    doc.text("Payment Summary", RIGHT - 2, y + 10.5, { align: "right" });
    y += 14.5;
    doc.rect(LEFT, y, 459, 11.5);
    doc.rect(LEFT + 459, y, RIGHT - LEFT - 459, 11.5);
    style("normal", 7.5);
    doc.text("TOTAL :", LEFT + 456, y + 8, { align: "right" });
    doc.text(plain(bill.total), RIGHT - 2, y + 8, { align: "right" });
    y += 11.5;
    const right: [string, number][] = [
      [`TDS ${tdsPercent}% :`, bill.tds],
      ["TOTAL (BEFORE GST)", bill.taxable],
      [`GST AMOUNT (${gstPercent}%)`, bill.gst],
      ["GRAND TOTAL (INCL. GST)", bill.total],
      ["RECEIVED AMOUNT", received],
      ["AMOUNT DUE", bill.due],
    ];
    const left = ["BANK DETAILS:", ...ISSUER.bank, ""];
    right.forEach(([label, value], index) => {
      doc.rect(LEFT, y, 179, SUMMARY_ROW);
      doc.rect(LEFT + 179, y, 179, SUMMARY_ROW);
      doc.rect(LEFT + 358, y, RIGHT - LEFT - 358, SUMMARY_ROW);
      style(index ? "normal" : "bold", 7.5);
      doc.text(left[index], LEFT + 3, y + 7.8);
      doc.text(label, LEFT + 182, y + 7.8);
      style("normal", 7.5);
      doc.text(plain(value), RIGHT - 3, y + 7.8, { align: "right" });
      y += SUMMARY_ROW;
    });
    style("normal", 8);
    doc.text(ISSUER.name, 440, y + 13, { align: "center" });
    doc.text("AUTHORIZED SIGNATORY", 454, y + 53, { align: "center" });
    style("bold", 8);
    doc.text('"Thanking you for your Business"', (LEFT + RIGHT) / 2, y + 74, { align: "center" });
  };

  invoices.forEach((invoice, index) => {
    if (index) newPage();
    else pageHead();
    billTo(invoice);
    tableHead();
    invoice.row.trips.forEach(tripRow);
    summary(invoice);
  });
  doc.save(`${fileName}.pdf`);
}
