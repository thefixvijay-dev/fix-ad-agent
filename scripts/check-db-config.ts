import "dotenv/config";

const value = process.env.DATABASE_URL ?? "";

console.log("Value exists:", Boolean(value));
console.log("Length:", value.length);
console.log("Starts with postgresql://:", value.startsWith("postgresql://"));
console.log("Has surrounding quotes:", value.startsWith('"') || value.endsWith('"'));
console.log("Has whitespace:", /\s/.test(value));
console.log("Has DATABASE_URL prefix:", value.startsWith("DATABASE_URL="));
console.log("Has command prefix:", /^(psql|postgres)\s/.test(value));

try {
  const url = new URL(value.trim());
  console.log("URL valid:", true);
  console.log("Hostname:", url.hostname);
  console.log("Database:", url.pathname);
} catch (error: any) {
  console.log("URL valid:", false);
  console.log("Reason:", error.message);
}
