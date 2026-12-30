/**
 * Our own vehicles, as listed by the office on 2026-12-30, for filling the empty
 * vehicle master once: number, type, year and make, empty where the list had none.
 * Delete this file, addOurVehicles() and its button in VehicleMaster when the list
 * is on dev and live.
 */
const LIST: [vehicleNo: string, vehicleType: string, year: string, make: string][] = [
  ["TN 04 AH 1600", "Trailer", "2011", "TATA MOTORS"],
  ["TN 04 AV 5320", "Trailer", "2019", "TATA MOTORS"],
  ["TN 04 AW 3544", "Trailer", "2019", "TATA MOTORS"],
  ["TN 04 AW 3570", "Trailer", "2019", "TATA MOTORS"],
  ["TN 28 BM 5638", "Trailer", "2014", "Ashok Leyland"],
  ["TN 04 AV 5391", "Trailer", "2019", "TATA MOTORS"],
  ["TN 04 AE 0180", "Trailer", "2009", "Ashok Leyland"],
  ["TN 04 BE 8853", "Trailer", "2025", "Ashok Leyland"],
  ["TN 04 BE 8862", "Trailer", "2025", "Ashok Leyland"],
  ["TN 04 BE 8817", "Trailer", "", ""],
  ["TN 04 BE 8897", "Trailer", "2025", "Ashok Leyland"],
  ["TN 04 AJ 6967", "Trailer", "2012", "TATA MOTORS"],
  ["TN 88 C 8759", "Trailer", "2006", "Ashok Leyland"],
  ["TN 48 Y 1444", "Trailer", "2011", "Ashok Leyland"],
  ["TN 28 BA 5673", "Trailer", "2011", "Ashok Leyland"],
  ["TN 04 BC 8134", "Trailer", "2024", "Ashok Leyland"],
  ["TN 04 BC 8200", "Trailer", "2024", "Ashok Leyland"],
  ["TN 04 BE 8196", "Trailer", "2025", "Ashok Leyland"],
  ["TN 04 BC 8177", "Trailer", "2024", "Ashok Leyland"],
  ["TN 28 AJ 4536", "Trailer", "2011", "Ashok Leyland"],
  ["TN 18 CB 6481", "", "", ""],
  ["TN 04 BC 8196", "", "", ""],
  ["TN 88 C 6664", "Trailer", "2007", "Ashok Leyland"],
];

export const OUR_VEHICLES = LIST.map(([vehicleNo, vehicleType, year, make]) => ({
  vehicleNo,
  vehicleType,
  year,
  make,
}));
