/* A catalog shaped like the live one (deep check Nov 29, 2026): the box 153 balloons, the laser mazes (one shared maze
   unit) and gun packs, paddle boats, and the hidden ocean ball sets and laser add-on packs. Laser prices match the approved key 9 lines; the rest are samples. */
import { db, schema } from "@/lib/db";

export async function seedPhoneCatalog() {
  const [balloons, laser, paddle, ocean, addons] = await db
    .insert(schema.categories)
    .values([
      { name: "Jumping Balloons", spokenName: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true },
      { name: "Laser Tag and Inflatable Mazes", spokenName: "Laser Tag and Inflatable Mazes", ivrDigit: 2, sortOrder: 2, active: true },
      { name: "Paddle Boats", spokenName: "Paddle Boats", ivrDigit: 3, sortOrder: 3, active: true },
      { name: "Ocean balls", spokenName: "Ocean balls", sortOrder: 9, active: true },
      { name: "Laser tag add-ons", spokenName: "Laser tag add-ons", sortOrder: 10, active: true },
    ])
    .returning();
  const p = await db
    .insert(schema.products)
    .values([
      { categoryId: balloons.id, name: "Soft Hop", priceCents: 16500, quantity: 20, sortOrder: 1, active: true, dimensions: "13 by 13 by 12 feet" },
      { categoryId: balloons.id, name: "Sunlight Spot", priceCents: 17500, quantity: 1, sortOrder: 2, active: true },
      { categoryId: balloons.id, name: "Blue Bounce", priceCents: 18500, quantity: 1, sortOrder: 3, active: true },
      { categoryId: balloons.id, name: "Mega Mountain", priceCents: 35000, quantity: 1, sortOrder: 10, active: true },
      { categoryId: laser.id, name: "Maze with 6 laser guns", priceCents: 45000, quantity: 1, sortOrder: 1, active: true, stockGroup: "maze" },
      { categoryId: laser.id, name: "Maze with 4 laser guns", priceCents: 38000, quantity: 1, sortOrder: 2, active: true, stockGroup: "maze" },
      { categoryId: laser.id, name: "6 Laser Guns", priceCents: 11000, quantity: 6, sortOrder: 3, active: true },
      { categoryId: laser.id, name: "4 Laser Guns", priceCents: 7500, quantity: 6, sortOrder: 4, active: true },
      { categoryId: paddle.id, name: "Paddle Boat", priceCents: 9000, quantity: 20, sortOrder: 1, active: true },
      { categoryId: ocean.id, name: "200 ocean balls", priceCents: 0, quantity: 10, sortOrder: 1, active: true },
      { categoryId: ocean.id, name: "500 ocean balls", priceCents: 0, quantity: 10, sortOrder: 2, active: true },
      { categoryId: ocean.id, name: "700 ocean balls", priceCents: 0, quantity: 10, sortOrder: 3, active: true },
      { categoryId: addons.id, name: "Extra 6 gun pack", priceCents: 7500, quantity: 6, sortOrder: 1, active: true },
      { categoryId: addons.id, name: "Extra 4 gun pack", priceCents: 5000, quantity: 6, sortOrder: 2, active: true },
    ])
    .returning();
  const byName = Object.fromEntries(p.map((x) => [x.name, x]));
  return { balloons, laser, paddle, ocean, addons, byName };
}
