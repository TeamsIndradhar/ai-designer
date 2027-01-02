# Owner requests — round 12 (M1–M3): accessories

Received 2027-01-02. Built (ADR-134).

| #   | Request                                                                                   | Where                                                                                    |
| --- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| M1  | Markings in classes, with pictures, chosen before they are placed                         | `garment-model` `schema/accessory.ts`, `patterns/accessories.tsx`                        |
| M2  | Picture, supplier, price, quantity and the other details inside Markings, not only in BoM | `patterns/accessories.tsx` (`AccessoryDetails`), `markings-panel.tsx`, `trims-panel.tsx` |
| M3  | An Accessory library                                                                      | `/accessories`, editor tab “Accessory library”, library item kind `accessory`            |

## Rules

- An accessory **is a material** with a class (`material.accessory`), so BoM, Product costing,
  purchase orders and the tech pack need nothing of their own for it.
- A class is a built-in one (`ACCESSORY_CLASSES`) or a name of the designer's own. It decides the unit
  (metre or piece) and how it is marked: along a seam, as buttons, as a hole, in a box, as a label.
- Its quantity is counted from the pattern; a typed quantity wins.
- Marks in a box show the accessory's picture on the pattern.
- The Accessory library and the Material library hold the same details. Buttons, trims, labels and
  others already saved as materials can be moved over, and are found in Markings either way.
- Using a library entry copies it into the design. “Save to library” on an accessory with the same
  picture as an entry updates that entry.

## Database

No migration: the library's `kind` is text, and the class is in JSON.

## Not in this round

The older trim library (Component library page, ADR-084) stays as it is.
