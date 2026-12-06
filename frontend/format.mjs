export const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format;

export const quantity = (count, noun) => count + " " + noun + (count === 1 ? "" : "s");
