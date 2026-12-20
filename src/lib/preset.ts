export interface AuditFormState {
  brandName: string;
  privacyPolicyUrl: string;
  privacyPolicyText: string;
  optInText: string;
  sampleMessages: string[];
}

/** A realistic failing submission from a GoHighLevel agency onboarding a roofing client. */
export const SAMPLE_FAILING_AGENCY: AuditFormState = {
  brandName: "Apex Roofing & Solar",
  privacyPolicyUrl: "https://apexroofingsolar.com/privacy-policy",
  privacyPolicyText: `Privacy Policy

Last updated: March 3, 2024

Apex Roofing & Solar ("we", "us") respects your privacy. This policy explains how we handle information collected through our website and lead forms.

Information we collect
We collect your name, email address, phone number, home address, and details about your roofing or solar project when you fill out a form or request a quote. We also collect cookies and analytics data about how you use our website.

How we use your information
We use your information to prepare estimates, schedule inspections, improve our services, and send you marketing communications about our products and offers.

Sharing your information
We may share your information with our affiliates, marketing partners, and other third parties for their marketing and advertising purposes. We may also share information with contractors who help us complete your project.

Your choices
You may opt out of marketing emails at any time by clicking the unsubscribe link at the bottom of any email. You may also manage cookies in your browser settings.

Contact us
If you have questions about this policy, please use the contact form on our website.`,
  optInText: "Enter your number to get texts about our roofing deals!",
  sampleMessages: [
    "🔥🔥 HUGE SUMMER SALE!!! Get 50% OFF your new roof NOW. Click here: bit.ly/3Xk9Roof — LIMITED TIME, ACT FAST!!!",
    "Hey {{contact.first_name}}, it's Mike. I saw your property online and wanted to see if you're still interested in solar? Book here tinyurl.com/solarbook or here https://calendly.com/mike-apex/15min",
    "Reminder: your roof inspection is tomorrow at 10am. Reply C to confirm or R to reschedule.",
  ],
};
