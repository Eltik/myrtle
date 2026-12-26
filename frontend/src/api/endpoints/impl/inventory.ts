import type { ItemEntry } from "#/types/generated/ItemEntry";
import { GET } from "../../core/endpoint";

interface IInventoryQuery {
    uid?: string;
}

export const getInventory = GET("/inventory", "optional")
    .query<IInventoryQuery>()
    .returns<ItemEntry[]>();
