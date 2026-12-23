/**
 * Business settings for a newly provisioned workshop.
 * Holds only what the signup form collects. Legal, tax and bank fields are
 * stored blank so no other business's details can appear before the owner fills them in.
 */
export function buildSignupAppSettings(input: {
  businessName: string;
  ownerName: string;
  email: string;
  phone: string;
}) {
  return {
    businessName: input.businessName,
    // Stays off until the owner turns it on and enters a GSTIN.
    gstRegistrationStatus: "NOT_REGISTERED" as const,
    identityContactName: input.ownerName,
    businessEmail: input.email,
    businessPhone: input.phone,
    // Signup verifies this number over WhatsApp.
    businessWhatsApp: input.phone,
    legalEntity: "",
    businessLogo: "",
    businessTagline: "",
    businessAddress: "",
    businessWebsite: "",
    gstin: "",
    companyPan: "",
    bankName: "",
    bankBranch: "",
    bankAccountNumber: "",
    bankIfsc: "",
    bankUpi: "",
  };
}
