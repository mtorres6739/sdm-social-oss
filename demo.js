export const bakery = "sunny-side";
export const socials = [
  "instagram",
  "facebook",
  "googlebusiness",
  "linkedin",
  "twitter",
  "tiktok",
  "pinterest",
  "youtube",
  "threads",
  "bluesky",
  "snapchat",
];
export function sampleDemo() {
  const now = new Date();
  const year = now.getFullYear(),
    month = now.getMonth(),
    max = new Date(year, month + 1, 0).getDate();
  const content = [
    [
      1,
      1,
      "Good morning, sunshine! Our butter croissants are out of the oven. Come get yours while the layers are still warm.",
    ],
    [
      2,
      11,
      "Two cups, one quiet corner. Who would you bring for a midweek coffee break?",
    ],
    [
      4,
      19,
      "Berry pies for two, with a buttery lattice crust. The hardest part is sharing.",
    ],
    [
      5,
      35,
      "A little flour and a lot of patience. A peek at the hands behind your favorite breads.",
    ],
    [
      7,
      33,
      "The bread basket is full! Find your favorite loaf for the week ahead.",
    ],
    [
      9,
      6,
      "A little pink, a little sparkle. Our celebration cupcakes are ready for their close-up!",
    ],
    [
      10,
      3,
      "Crisp edges, melty centers. That’s how we like our chocolate chip cookies. How about you?",
    ],
    [
      12,
      27,
      "The morning lineup is ready! Stop in and see what’s new in the pastry case.",
    ],
    [
      13,
      20,
      "Sunday brunch made sweeter with fresh berries and thick slices of French toast.",
    ],
    [
      15,
      9,
      "The swirl makes us smile. Come in for a cinnamon roll and a cup of coffee.",
    ],
    [
      16,
      31,
      "A pop of color for your afternoon. Which macaron would you pick first?",
    ],
    [
      18,
      2,
      "The secret to a beautiful crust? A long, slow rise. Take home a loaf from today’s batch.",
    ],
    [
      20,
      18,
      "Big day coming up? Let’s talk layers, fillings and chocolate ganache for your custom cake.",
    ],
    [
      21,
      26,
      "A moment of calm, poured just for you. Try a matcha latte with your morning pastry.",
    ],
    [
      23,
      8,
      "Behind the scenes with the morning crew. Every croissant is rolled by hand before sunrise.",
    ],
    [
      24,
      13,
      "Vanilla cupcakes topped with a cloud of frosting. A sweet addition to any gathering.",
    ],
    [
      26,
      4,
      "Doors are open, lights are on, and a fresh batch is on the way. Come say hello.",
    ],
    [27, 29, "A slice of homemade pie makes any afternoon a little sunnier."],
    [
      28,
      21,
      "The only thing better than a doughnut? A stack of them. Pick up a box for your team.",
    ],
    [30, 17, "Meet us at the counter for fresh bread and a slow morning."],
    [
      31,
      16,
      "Chocolate lovers, this one’s for you. A soft crumb under a generous swirl of cocoa buttercream.",
    ],
    [
      0,
      22,
      "Fresh fruit tarts are back in the case. Which one should we box up for you?",
    ],
    [
      0,
      32,
      "Planning a party? Tell us about your dream cake and we’ll help you design it.",
    ],
    [
      0,
      38,
      "An afternoon treat worth taking a break for. Join us for cake and coffee.",
    ],
    [0, 7, "Bread tip: store your loaf cut side down to keep the crumb soft."],
  ];
  const posts = content
    .filter(([day]) => day <= max)
    .map(([day, pic, caption], i) => {
      const status = !day
        ? pic === 32
          ? "In review"
          : "Draft"
        : [4, 10, 18, 24].includes(day)
          ? "In review"
          : [13, 28].includes(day)
            ? "Draft"
            : day < Math.min(16, now.getDate())
              ? "Published"
              : "Scheduled";
      const time = [
        "09:00",
        "11:30",
        "10:00",
        "14:00",
        "08:30",
        "12:00",
        "15:30",
      ][i % 7];
      return {
        id: "demo" + pic,
        status,
        caption,
        media: ["/bakery/" + pic + ".webp"],
        accounts: [
          ["instagram", "facebook"],
          ["instagram"],
          ["facebook", "googlebusiness"],
          ["instagram", "facebook"],
          ["googlebusiness"],
          ["instagram", "facebook"],
          ["instagram", "pinterest"],
        ][i % 7],
        when: day
          ? year +
            "-" +
            String(month + 1).padStart(2, "0") +
            "-" +
            String(day).padStart(2, "0") +
            "T" +
            time
          : "",
        demo: true,
      };
    });
  return {
    id: bakery,
    name: "Sunny Side Bakery",
    demo: true,
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    website: "",
    services: "Artisan breads, Fresh pastries, Custom cakes, Coffee",
    creativeKit: {
      primary: "#522319",
      accent: "#ffd275",
      font: "serif",
      logo: "",
      limit: 0,
      revision: 0,
    },
    industry: "Neighborhood bakery",
    about:
      "Small-batch bakery sharing a behind-the-scenes look at morning bakes, seasonal pastries and celebration cakes.",
    accounts: ["instagram", "facebook", "googlebusiness", "pinterest"].map(
      (platform) => ({
        platform,
        id: platform,
        displayName: "Sunny Side Bakery",
        status: "connected",
      }),
    ),
    profiles: [],
    posts,
  };
}
