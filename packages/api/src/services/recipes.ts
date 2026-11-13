import { RecipesService } from "@fm/sdk/recipes/v1/recipes_pb";

import { registerService } from "../client.ts";

registerService("recipes", RecipesService);
