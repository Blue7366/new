import React from "react";
import { createUseStyles } from "react-jss";
import {getItemUrl, itemNameToEncodedName} from "../../../services/catalog";
import CharacterCustomizationStore from "../../../stores/characterPage";
import useButtonStyles from "../../../styles/buttonStyles";
import ActionButton from "../../actionButton";
import ItemImage from "../../itemImage";
import Link from "../../link";

const onlyOneOf = [
  2, // tee shirt
  11, // shirt
  12, // pants
  18, /// face
  // body parts
  27,
  28,
  29,
  30,
  31,
  32,
  24,
];

const useEntryStyles = createUseStyles({
  itemName: {
    fontWeight: 400,
    marginBottom: 0,
    height: '42px',
    overflow: 'hidden',
    textAlign: 'left',
    fontSize: '13px',
    lineHeight: '20px',
  },
  image: {
    display: 'block',
    margin: '0 auto',
    maxWidth: '120px',
    textAlign: 'center',
  },
  wearButton: {
    fontSize: '12px',
    width: 'auto',
    paddingTop: '2px',
    paddingBottom: '2px',
    marginBottom: '10px',
    minWidth: '45px',
  },
  wearButtonWrapper: {
    position: 'relative',
    textAlign: 'center',
  },
  assetTypeLabel: {
    fontWeight: 600,
    color: '#666',
  },
  assetType: {
    color: '#0055b3',
  },
  assetTypeWrapper: {
    fontSize: '12px',
  },
  thumbWrapper: {
    height: '90px',
    overflow: 'hidden',
  },
  card: {
    minWidth: 0,
  },
});
const accessoryTypeIds = [8, 41, 42, 43, 44, 45, 46, 47];
const WardrobeEntry = props => {
  const s = useEntryStyles();
  const buttonStyles = useButtonStyles();
  const characterStore = CharacterCustomizationStore.useContainer();
  if (!characterStore.wearingAssets) return null;

  const isWearing = characterStore.wearingAssets.find(v => v.assetId === props.assetId) !== undefined;
  const isAccessory = accessoryTypeIds.includes(props.assetTypeId);
  const wearingAccessories = characterStore.wearingAssets.filter(v => v.assetType.id === 8);
  const isAtMaxItems = isAccessory && wearingAccessories.length >= 6;

  return <div className={s.card}>
    <div className={s.image}>
      <div className={s.wearButtonWrapper}>
        <ActionButton disabled={characterStore.isRendering || (isAtMaxItems && !isWearing)} label={isWearing ? 'Wearing' : 'Wear'} className={s.wearButton + ' ' + (isWearing ? buttonStyles.continueButton : buttonStyles.continueButton)} onClick={() => {
          if (isWearing) {
            characterStore.setWearingAssets(characterStore.wearingAssets.filter(v => {
              return v.assetId !== props.assetId;
            }));
          } else {
            let newArr = characterStore.wearingAssets || [];
            if (onlyOneOf.includes(props.assetTypeId)) {
              newArr = newArr.filter(v => {
                return v.assetType.id !== props.assetTypeId;
              })
            }
            characterStore.setWearingAssets([...newArr, {
              assetId: props.assetId,
              name: props.name,
              assetType: {
                id: props.assetTypeId,
                name: props.assetTypeName,
              }
            }])
          }
        }}/>
      </div>
      <div className={s.thumbWrapper}>
        <ItemImage id={props.assetId}/>
      </div>
    </div>
    <p className={s.itemName}>
      <Link href={getItemUrl({assetId: props.assetId, name: props.name})}>
        <a>
          {props.name}
        </a>
      </Link>
    </p>
    {
      props.showAssetType && <div className={s.assetTypeWrapper}>
        <span className={s.assetTypeLabel}>Type: </span> <span className={s.assetType}>{props.assetTypeName}</span>
      </div>
    }
  </div>;
}

export default WardrobeEntry;
