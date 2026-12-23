export type Place = {
  id: string;
  name: string;
  region: string;
  lat: number;
  lng: number;
  blurb: string;
};

export const places: Place[] = [
  {
    id: "makkah",
    name: "مكة المكرمة",
    region: "السعودية",
    lat: 21.4225,
    lng: 39.8262,
    blurb: "الكعبة وقلب الحرم",
  },
  {
    id: "madinah",
    name: "المدينة المنورة",
    region: "السعودية",
    lat: 24.4672,
    lng: 39.6112,
    blurb: "المسجد النبوي",
  },
  {
    id: "riyadh",
    name: "الرياض",
    region: "السعودية",
    lat: 24.7136,
    lng: 46.6753,
    blurb: "هضبة نجد",
  },
  {
    id: "dubai",
    name: "دبي",
    region: "الإمارات",
    lat: 25.2048,
    lng: 55.2708,
    blurb: "خور دبي والأبراج",
  },
  {
    id: "doha",
    name: "الدوحة",
    region: "قطر",
    lat: 25.2854,
    lng: 51.531,
    blurb: "ساحل الخليج",
  },
  {
    id: "muscat",
    name: "مسقط",
    region: "عُمان",
    lat: 23.588,
    lng: 58.3829,
    blurb: "جبال الحجر والبحر",
  },
  {
    id: "cairo",
    name: "القاهرة",
    region: "مصر",
    lat: 30.0444,
    lng: 31.2357,
    blurb: "حيث يضيق النيل",
  },
  {
    id: "luxor",
    name: "الأقصر",
    region: "مصر",
    lat: 25.6872,
    lng: 32.6396,
    blurb: "معابد الضفة الشرقية",
  },
  {
    id: "jerusalem",
    name: "القدس",
    region: "فلسطين",
    lat: 31.778,
    lng: 35.2354,
    blurb: "البلدة القديمة",
  },
  {
    id: "petra",
    name: "البتراء",
    region: "الأردن",
    lat: 30.3285,
    lng: 35.4444,
    blurb: "السيق والمدينة الوردية",
  },
  {
    id: "istanbul",
    name: "إسطنبول",
    region: "تركيا",
    lat: 41.0082,
    lng: 28.9784,
    blurb: "البوسفور بين بحرين",
  },
  {
    id: "marrakech",
    name: "مراكش",
    region: "المغرب",
    lat: 31.6295,
    lng: -7.9811,
    blurb: "ساحات الأطلس",
  },
  {
    id: "tunis",
    name: "تونس",
    region: "تونس",
    lat: 36.8065,
    lng: 10.1815,
    blurb: "خليج قرطاج",
  },
  {
    id: "paris",
    name: "باريس",
    region: "فرنسا",
    lat: 48.8566,
    lng: 2.3522,
    blurb: "جزيرة المدينة",
  },
  {
    id: "rome",
    name: "روما",
    region: "إيطاليا",
    lat: 41.8902,
    lng: 12.4922,
    blurb: "التلال السبعة",
  },
  {
    id: "london",
    name: "لندن",
    region: "بريطانيا",
    lat: 51.5074,
    lng: -0.1278,
    blurb: "منعطف التيمز",
  },
  {
    id: "reykjavik",
    name: "ريكيافيك",
    region: "آيسلندا",
    lat: 64.1466,
    lng: -21.9426,
    blurb: "حافة الأطلسي الشمالي",
  },
  {
    id: "nyc",
    name: "نيويورك",
    region: "الولايات المتحدة",
    lat: 40.7128,
    lng: -74.006,
    blurb: "ميناء هدسون",
  },
  {
    id: "rio",
    name: "ريو دي جانيرو",
    region: "البرازيل",
    lat: -22.9068,
    lng: -43.1729,
    blurb: "خليج غوانابارا",
  },
  {
    id: "tokyo",
    name: "طوكيو",
    region: "اليابان",
    lat: 35.6762,
    lng: 139.6503,
    blurb: "خليج طوكيو",
  },
  {
    id: "singapore",
    name: "سنغافورة",
    region: "سنغافورة",
    lat: 1.3521,
    lng: 103.8198,
    blurb: "مضيق ملقا",
  },
  {
    id: "sydney",
    name: "سيدني",
    region: "أستراليا",
    lat: -33.8688,
    lng: 151.2093,
    blurb: "مرفأ جاكسون",
  },
  {
    id: "capetown",
    name: "كيب تاون",
    region: "جنوب أفريقيا",
    lat: -33.9249,
    lng: 18.4241,
    blurb: "ملتقا المحيطين",
  },
  {
    id: "nairobi",
    name: "نيروبي",
    region: "كينيا",
    lat: -1.2921,
    lng: 36.8219,
    blurb: "هضبة شرق أفريقيا",
  },
];

export function findPlace(id: string | null): Place | undefined {
  if (!id) return undefined;
  return places.find((place) => place.id === id);
}

export function formatCoord(lat: number, lng: number): string {
  const ns = lat >= 0 ? "شمالاً" : "جنوباً";
  const ew = lng >= 0 ? "شرقاً" : "غرباً";
  return `${Math.abs(lat).toFixed(2)}° ${ns} · ${Math.abs(lng).toFixed(2)}° ${ew}`;
}
