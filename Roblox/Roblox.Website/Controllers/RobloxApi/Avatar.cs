using Microsoft.AspNetCore.Mvc;
namespace Roblox.Website.Controllers;

[ApiController]
[Route("/")]
public class AvatarRBX : ControllerBase
{
    [HttpGetBypass("/v1/avatar-fetch")]
    [HttpGetBypass("/v1.1/avatar-fetch")]
    public async Task<IActionResult> CharacterFetch(long? placeId, long userId, bool forceR15 = false)
    {
        var requestBaseUrl = $"{Request.Scheme}://{Request.Host}";
        var wornAssets = await services.avatar.GetWornAssets(userId);
        var avatar = await services.avatar.GetAvatar(userId);
        var assetInfo = await services.assets.MultiGetInfoById(wornAssets);

        var bodyColors = new
        {
            headColorId = avatar.headColorId,
            leftArmColorId = avatar.leftArmColorId,
            leftLegColorId = avatar.leftLegColorId,
            rightArmColorId = avatar.rightArmColorId,
            rightLegColorId = avatar.rightLegColorId,
            torsoColorId = avatar.torsoColorId,
            HeadColor = avatar.headColorId,
            LeftArmColor = avatar.leftArmColorId,
            LeftLegColor = avatar.leftLegColorId,
            RightArmColor = avatar.rightArmColorId,
            RightLegColor = avatar.rightLegColorId,
            TorsoColor = avatar.torsoColorId,
        };

        var scales = new
        {
            height = 1,
            Height = 1,
            width = 1,
            Width = 1,
            head = 1,
            Head = 1,
            depth = 1,
            Depth = 1,
            proportion = 0,
            Proportion = 0,
            bodyType = 0,
            BodyType = 0,
        };

        var equippedGearVersionIds = assetInfo
            .Where(asset => asset.assetType == Roblox.Models.Assets.Type.Gear)
            .Select(asset => asset.id)
            .ToList();

        var accessoryVersionIds = assetInfo
            .Where(asset => asset.assetType != Roblox.Models.Assets.Type.Gear
                            && placeId != 0)
            .Select(asset => asset.id)
            .ToList();

        var animationAssetIds = assetInfo
            .Where(asset => asset.assetType == Roblox.Models.Assets.Type.RunAnimation
                            || asset.assetType == Roblox.Models.Assets.Type.JumpAnimation
                            || asset.assetType == Roblox.Models.Assets.Type.FallAnimation
                            || asset.assetType == Roblox.Models.Assets.Type.ClimbAnimation
                            || asset.assetType == Roblox.Models.Assets.Type.IdleAnimation
                            || asset.assetType == Roblox.Models.Assets.Type.WalkAnimation
                            || asset.assetType == Roblox.Models.Assets.Type.SwimAnimation)
            .GroupBy(asset => asset.assetType.ToString().Replace("Animation", "").ToLower())
            .ToDictionary(group => group.Key, group => group.First().id);

        var rigType = forceR15 ? "R15" : "R6";
        return Ok(new
        {
            resolvedAvatarType = rigType,
            accessoryVersionIds,
            equippedGearVersionIds,
            assetAndAssetTypeIds = assetInfo
                .Where(asset => !animationAssetIds.ContainsKey(asset.assetType.ToString().Replace("Animation", "").ToLower()))
                .Select(asset => new
                {
                    assetId = asset.id,
                    assetTypeId = (int)asset.assetType,
                }),
            backpackGearVersionIds = equippedGearVersionIds,
            animationAssetIds,
            playerAvatarType = rigType,
            scales,
            bodyColorsUrl = $"{requestBaseUrl}/Asset/BodyColors.ashx?userId={userId}",
            bodyColors,
            emotes = Array.Empty<object>(),
        });
    }
}
