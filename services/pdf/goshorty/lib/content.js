"use strict";

/**
 * Static policy wording for KGM short-period private car cover.
 *
 * Everything that can change per policy (excess amounts, endorsement selection,
 * named drivers, permitted use) is interpolated from the policy object instead
 * of being hard-coded, so a £750 excess policy prints £750 everywhere.
 */

const ENDORSEMENT_LIBRARY = {
  NTP: {
    title: "NTP - Additional Excess",
    body: (policy) => [
      "In the event of an incident resulting in a claim under the policy where:",
      "i) there is a non-traceable responsible third party: or",
      "ii) the incident is a fault incident involving no other party",
      `an excess of ${policy.excess.nonTraceable} will apply.This excess will be in addition to any other excess shown elsewhere in this policy document or on your policy schedule or in any endorsement.`,
    ],
  },
  XAD: {
    title: "XAD - Alterations",
    body: () => [
      "No amendments, alterations or changes can be made to this policy or certificate of insurance once issued.",
    ],
  },
  XDO: {
    title: "XDO - Excluding Driving Other Cars",
    body: () => ["The driving of other cars is not permitted under this insurance."],
  },
  XMV: {
    title: "XMV - Impounded Vehicles",
    body: () => [
      "This policy cannot be used for the purpose of recovering an impounded or confiscated vehicle.",
    ],
  },
  XSH: {
    title: "XSH - Self-Drive Hire",
    body: () => [
      "There is no cover under this policy when the insured vehicle is owned by, operated by, supplied by, hired or rented from any Claims, Credit hire or Accident Management Company.",
    ],
  },
};

/** Standard endorsement set issued on every KGM short-period policy. */
const DEFAULT_ENDORSEMENTS = ["NTP", "XAD", "XDO", "XMV", "XSH"];

/** The Schedule breaks to page 2 after this endorsement, as in the source PDF. */
const ENDORSEMENT_PAGE_BREAK_AFTER = "XMV";

const CERTIFICATE_PERSONS_PREAMBLE = [
  "Those specified below provided that the person holds a valid licence to drive the vehicle or has held and is not disqualified",
  "from holding or obtaining such a licence.",
];

/**
 * Certificate section 6.
 * KGM's wording separates "social, domestic, pleasure and business" from
 * "social, domestic and pleasure". The clause is chosen from the policy so the
 * certificate never claims wider use than the customer bought.
 */
const CERTIFICATE_USE = {
  business: [
    "The policy covers the insured vehicle for social, domestic, pleasure and business use excluding the carriage of passengers",
    "or goods for hire or reward.",
  ],
  pleasure: [
    "The policy covers the insured vehicle for social, domestic and pleasure use excluding the carriage of passengers",
    "or goods for hire or reward.",
  ],
  exclusions: [
    "Exclusions include use for hiring, racing, pace making, speed testing or competitions, performance testing, the carriage",
    "of goods or passengers for hire and reward, or for any purpose in connection with the motor trade.",
  ],
};

const CERTIFICATE_CERTIFY = {
  line1:
    "I hereby certify that the Insurance to which this Certificate relates  satisfies the requirements of the relevant Law  applicable in Great Britain,",
  line2:
    "Northern Ireland, the Isle of Man, the Island of Guernsey, the Island of Jersey and the Island of Alderney.",
  signatory: "For and on behalf of the Underwriter's subscribing to",
  signName: "Neil Manvell",
  signRole: "Motor Underwriter",
  advice:
    "Advice to Third Parties - Nothing contained in this Certificate affects your right as a third party to make a claim.",
  note:
    "NOTE - This certificate relates to Road Traffic Act cover only - for full details of the cover reference should be made to the Insurance Document.",
  warning:
    "WARNING - Ensure that the use shown in Section 6 above meets your requirements - if not consult your Broker or Agent. When the use is limited to driving to and from work by the Insured and Spouse driving to and from work by any other person is not covered.",
  laser:
    "THIS CERTIFICATE OF INSURANCE HAS BEEN PREPARED ON A LASER PRINTER AND IS NOT VALID IF IT HAS BEEN ALTERED IN ANY WAY",
};

const CERTIFICATE_CHANGE = {
  changeTitle: "Change of Vehicle",
  changeBody:
    "Whilst this certificate is evidence that the limited cover required by the Road Traffic Acts applies to any motor vehicle described above the Policyholder must nevertheless (in accordance with the Policy terms) advise the Insurer of any change of vehicle in order to obtain the full Policy cover for the new vehicle.",
  transferTitle: "Transfer of Interest",
  transferBody:
    "This certificate is not transferable to a new owner of the vehicle and should be returned to the Insurer for cancellation if ownership of the vehicle is changed.",
};

const CERTIFICATE_EUROPE = [
  {
    lead: "The insurance evidenced by this Certificate of Motor Insurance extends to include the compulsory motor insurance requirements of:",
    a: "a. any other member country of the European Union",
    b: "b. Iceland, Norway, Switzerland, Liechtenstein and Croatia",
  },
  {
    lead: "Cette attestation d'assurance automobile remplace la carte d'assurance automobile internationale (carte verte) et est la preuve que l'assurance couvre egalement les exigences d'assurance automobile obligatoires",
    a: "a. de n'importe quel pays membre de la Communaute Europeenne",
    b: "b. de l'Islande, de la Norvege, de la Suisse, de la Liechtenstein et de la Croatie",
  },
  {
    lead: "Die ihnen ausgehandigte Kfz-Versicherungsbestatigung tritt an die Steile ces Internationalen Versicherungsscheins (der grunen Karte) und bildet den Nackweis dafur, dass sich der Versicherungsschutz ebenfalls auf die gesetzlich vorgeschriebenen Versicherungserfordernisse der folgenden Lander erstreckt",
    a: "a. samtliche Mitgliedstaaten der Europaischen Gemeinschaft",
    b: "b. Island, Norwegan, Schweiz, Liechtenstein und Kroatien",
  },
  {
    lead: 'El Certificado de Seguro de Automatores que le fue presentado reemplaza a la Tarjeta internacional de Seguro de Automotores (la "Tarjeta Verde") y demuestra que el seguro se extiende para incluir los requisitos obligtorios de seguro de automotores de',
    a: "a. cualquier pais miembro de la Comunidad Economica Europea",
    b: "b. Islandia, Noruega, Suiza, Liechtenstein y Croacia",
  },
];

const PROPOSAL_INTRO = {
  title: "Statement of fact - KGM Private Car",
  subtitle: "Important - Please read carefully",
  body:
    "This Statement of Fact is a record of information given by you which has been used to assess the risk and decide terms and conditions for your contract of insurance.You must check this document and tell us straight away if any of the information is incorrect or incomplete. Failure to do this may mean that your policy becomes invalid or does not operate in the event of a claim or that you may experience difficulty getting insurance or need to pay extra premium in the future. Any amendment to your information may change your terms or conditions or mean that we may no longer be able to offer cover.",
  declarationTitle: "KGM Private Car - Short Term Insurance Declaration",
  declarationBody:
    "This is a copy of the declaration that you have agreed to as part of purchasing insurance from GoShorty you have agreed that you meet the following Assumptions and Eligibility Criteria. Failure to meet the Assumptions and Eligibility Criteria could invalidate your insurance.You must make sure that you continue to fit this criteria at all times.",
};

/** Declaration list. `**text**` marks bold runs. */
const PROPOSAL_DECLARATION = [
  {
    n: "1.",
    text: "I declare that I:",
    items: [
      ["a.", "Hold a current United Kingdom Driving Licence with a Full Entitlement to drive a Motor Car for at least 6 months."],
      ["b.", "Have no more than 6 penalty points for any motoring convictions endorsed on my driving licence in the past 3 years."],
      ["c.", "Am not aware of any pending prosecution or Police enquiry pending for any motoring offences."],
      ["d.", "Am not and have not been disqualified from driving a motor vehicle or had my driving licence revoked within the last 5 years."],
      ["e.", "Have no current Anti-Social Behaviour Order (ASBO) or a Criminal Behaviour Order (CBO) and have no pending prosecution or police enquiry relating to a criminal offence."],
      ["f.", "Have no criminal convictions that are not considered as \u201cspent\u201d and I am not awaiting trial following a criminal offence charge. (A spent conviction is one which, under the terms of the Rehabilitation of Offenders Act 1974, can be effectively ignored after a specified amount of time). If, however, you have received a custodial sentence of more than 4 years, your conviction will never become spent if related to serious violent, sexual or terrorist offences."],
      ["g.", "Have had no more than 1 accident, claim or loss in the past 3 years that was considered my fault, either partially or fully. Fire, theft and malicious damage claims are all considered fault claims."],
      ["h.", "Have been a permanent UK resident for at least the last 24 months."],
      ["i.", "Have not had any previous insurance policy declined or refused or had any additional terms imposed or had any previous insurance policy cancelled or voided by the insurer."],
    ],
  },
  {
    n: "2.",
    text: "I declare that the vehicle:",
    items: [
      ["a.", "Is not a Van, Lorry, Minibus, Horsebox, Motor Caravan, Motor Home, Recovery Vehicle, Licenced Taxi or Minicab or a Tipper."],
      ["b.", "Has no more than 5 seats in total and is right-hand drive only and has a valid MOT certificate (if required) and has not been recorded as a Category A or B insurance total loss."],
      ["c.", "Will only be used for Social, Domestic and Pleasure purposes or in person by you in connection with your business."],
      ["d.", "Will not be used for carriage of goods or passengers for hire and reward, racing, pace-making, speed testing, competitions, rallies or trials, track days, whether on a road, track or at an off-road event, commercial travelling, scrap waste or use for any purpose in relation to the motor trade."],
      ["e.", "Will **not** be used to carry hazardous, corrosive or explosive goods."],
      ["f.", "Has **not** been modified or altered from the manufacturer's standard specification. Such modifications could include changes to the bodywork (such as spoilers and body kits), changes to the brakes or suspension (including lowering the vehicle), cosmetic changes (such as alloy wheels or tinted windows), changes affecting performance (such as engine management enhancements including \"chipping\" and the exhaust system). This is not a full list of all possible changes and you should seek guidance from a professional if you are in any doubt about changes that may have been made to your vehicle."],
      ["g.", "Is a UK registered vehicle that was manufactured for use in the United Kingdom and has not been imported other than through the manufacturers normal import arrangements."],
      ["h.", "Will be in the UK at the start and end of the policy."],
      ["i.", "Will not be exported from the UK during the duration of the policy."],
      ["j.", "Has a current market value not exceeding \u00a350,000."],
    ],
  },
  { n: "3.", text: "I am aware that this temporary insurance policy cannot be used for Hire or Loan Vehicles (i.e. Vehicle Rentals, Vehicle Salvage or Recovery Agents, Credit Hire Vehicles or Companies and Accident Management Companies)." },
  { n: "4.", text: "I declare that the Certificate of Motor Insurance and any other document will not be used as evidence of insurance for the release of a vehicle impounded or confiscated by the Police or Local Authority." },
  { n: "5.", text: (policy) => `I am aware that this policy has a minimum excess in respect of Accidental Damage, Malicious Damage, Fire and Theft claims of ${policy.excess.mandatory}.` },
  { n: "6.", text: (policy) => `I am aware in the event of an incident resulting in a claim under this policy where there is a non-traceable responsible third party, or the incident is a fault incident involving no other party, an additional ${policy.excess.nonTraceable} excess will apply.` },
  { n: "7.", text: "I am aware that the driving of other cars is not permitted under this policy." },
  { n: "8.", text: "I am aware that no amendments, alterations or changes can be made to this policy or Certificate of Motor Insurance once issued." },
  { n: "9.", text: "I have read and agree that the above conditions are met and that I have taken reasonable care not to make any misrepresentation of the information I have provided." },
];

module.exports = {
  ENDORSEMENT_LIBRARY,
  DEFAULT_ENDORSEMENTS,
  ENDORSEMENT_PAGE_BREAK_AFTER,
  CERTIFICATE_PERSONS_PREAMBLE,
  CERTIFICATE_USE,
  CERTIFICATE_CERTIFY,
  CERTIFICATE_CHANGE,
  CERTIFICATE_EUROPE,
  PROPOSAL_INTRO,
  PROPOSAL_DECLARATION,
};
