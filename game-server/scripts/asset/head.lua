local assetId = {1234};
local jobId = "InsertJobIdHere";
local baseURL = "http://zekoro.org";
local uploadURL = "UPLOAD_URL_HERE";
local ScriptContext = game:GetService("ScriptContext");
local Lighting = game:GetService("Lighting");
local ContentProvider = game:GetService("ContentProvider");
local HttpService = game:GetService("HttpService");
local ThumbnailGenerator = game:GetService("ThumbnailGenerator");
local Players = game:GetService("Players");

game:GetService("StarterGui"):SetCoreGuiEnabled(Enum.CoreGuiType.All, false);
ThumbnailGenerator.GraphicsMode = 2;
HttpService.HttpEnabled = true;
ScriptContext.ScriptsDisabled = true;
Lighting.Outlines = false;

pcall(function()
    ContentProvider:SetBaseUrl(baseURL .. "/")
    game:GetService("ContentProvider"):SetAssetUrl(baseURL .. "/Asset/")
    game:GetService("InsertService"):SetAssetUrl(baseURL .. "/Asset/?id=%d")
    game:GetService("InsertService"):SetAssetVersionUrl(baseURL .. "/Asset/?assetversionid=%d")
    Players:SetChatFilterUrl(baseURL .. "/Game/ChatFilter.ashx")
end)

local function render()
    local id = assetId[1];
    local model = Instance.new("Model");
    local asset = game:GetService("InsertService"):LoadAsset(id);

    for _, child in pairs(asset:GetChildren()) do
        child.Parent = model;
    end

    model.Parent = workspace;

    -- Head assets sometimes need a tiny warmup render before the final click.
    ThumbnailGenerator:Click("png", 1, 1, true, false);
    local encoded = ThumbnailGenerator:Click("png", _X_RES_, _Y_RES_, true, false);

    local ok, data = pcall(function()
        return HttpService:PostAsync(uploadURL, HttpService:JSONEncode({
            ["type"] = "Asset",
            ["assetId"] = id,
            ["thumbnail"] = encoded,
            ["accessKey"] = "AccessKey",
            ["jobId"] = jobId,
        }), Enum.HttpContentType.TextPlain);
    end);

    print("[debug] post over", ok, data);
end

local ok, data = pcall(function()
    return render();
end);

print(ok, data);
print("[debug] exit game");
