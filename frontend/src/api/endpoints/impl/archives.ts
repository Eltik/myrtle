import type { ArchiveDemographics } from "#/types/generated/ArchiveDemographics";
import type { ArchiveDossiers } from "#/types/generated/ArchiveDossiers";
import type { ArchiveHiddenFactions } from "#/types/generated/ArchiveHiddenFactions";
import type { ArchiveNetwork } from "#/types/generated/ArchiveNetwork";
import type { ArchiveOperator } from "#/types/generated/ArchiveOperator";
import { GET } from "../../core/endpoint";

export const network = GET("/archives/network")
    .server()
    .returns<ArchiveNetwork>();
export const dossiers = GET("/archives/operators")
    .server()
    .returns<ArchiveDossiers>();
export const demographics = GET("/archives/demographics")
    .server()
    .returns<ArchiveDemographics>();
export const hiddenFactions = GET(
    "/archives/hidden-factions",
)
    .server()
    .returns<ArchiveHiddenFactions>();
export const operator = GET("/archives/operator/{char_id}")
    .server()
    .returns<ArchiveOperator>();
