/** Express codes use ( ) @ * # too, also as the first character. Checked after trimming and upper-casing. */
export const PRODUCT_CODE = /^[A-Z0-9()@*#][A-Z0-9()@*#._/-]*$/;
