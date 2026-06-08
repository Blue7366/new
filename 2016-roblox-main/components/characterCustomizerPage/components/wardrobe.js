import React, { useEffect, useMemo, useState } from "react";
import { createUseStyles } from "react-jss";
import getFlag from "../../../lib/getFlag";
import { getInventory } from "../../../services/inventory";
import CharacterCustomizationStore from "../../../stores/characterPage";
import assetTypes from "../assetTypes";
import WardrobeEntry from "./wardrobeEntry";
import Link from "../../link";

const creatableAssets = [
  2, // T-Shirt
  11, // Shirt
  12, // Pants
];

const wardrobeTabs = [
  {
    name: 'Recent',
    filters: [
      { label: 'All', id: 2 },
      { label: 'Accessories', id: 8 },
      { label: 'Clothing', id: 11 },
      { label: 'Body Parts', id: 17 },
      { label: 'Animations', id: 24 },
      { label: 'Characters', id: 32 },
    ],
  },
  {
    name: 'Characters',
    filters: [
      { label: 'Packages', id: 32 },
      { label: 'Heads', id: 17 },
      { label: 'Faces', id: 18 },
    ],
  },
  {
    name: 'Clothing',
    filters: [
      { label: 'T-Shirts', id: 2 },
      { label: 'Shirts', id: 11 },
      { label: 'Pants', id: 12 },
    ],
  },
  {
    name: 'Accessories',
    filters: [
      { label: 'Hats', id: 8 },
      { label: 'Hair', id: 41 },
      { label: 'Face', id: 42 },
      { label: 'Neck', id: 43 },
      { label: 'Shoulder', id: 44 },
      { label: 'Front', id: 45 },
      { label: 'Back', id: 46 },
      { label: 'Waist', id: 47 },
    ],
  },
  {
    name: 'Head & Body',
    filters: [
      { label: 'Heads', id: 17 },
      { label: 'Faces', id: 18 },
      { label: 'Torsos', id: 27 },
      { label: 'Left Arms', id: 29 },
      { label: 'Right Arms', id: 28 },
      { label: 'Left Legs', id: 30 },
      { label: 'Right Legs', id: 31 },
    ],
  },
  {
    name: 'Animations',
    filters: [
      { label: 'Animations', id: 24 },
    ],
  },
];

const useWardrobeStyles = createUseStyles({
  toolbarTop: {
    alignItems: 'center',
    display: 'flex',
    justifyContent: 'flex-end',
    marginBottom: '26px',
  },
  marketplaceText: {
    fontSize: '14px',
    margin: '0 12px 0 0',
  },
  getMore: {
    background: '#008000',
    border: '1px solid #007100',
    color: '#fff',
    fontSize: '14px',
    lineHeight: '28px',
    minWidth: '66px',
    padding: '0 10px',
    textAlign: 'center',
    textDecoration: 'none',
  },
  tabsShell: {
    background: '#f5f5f5',
    borderBottom: '1px solid #bdbdbd',
  },
  tabs: {
    display: 'flex',
    flexWrap: 'wrap',
  },
  tab: {
    background: 'linear-gradient(#f2f2f2, #d8d8d8)',
    border: '1px solid #aaa',
    borderBottom: 0,
    color: '#222',
    cursor: 'pointer',
    fontSize: '15px',
    fontWeight: 600,
    lineHeight: '36px',
    minHeight: '36px',
    padding: '0 26px 0 10px',
    position: 'relative',
  },
  tabActive: {
    background: '#fff',
  },
  caret: {
    color: '#777',
    fontSize: '11px',
    position: 'absolute',
    right: '9px',
    top: '1px',
  },
  dropdownTray: {
    background: '#fff',
    border: '1px solid #bdbdbd',
    borderTop: 0,
    minHeight: '52px',
    padding: '13px 14px 12px',
  },
  filter: {
    color: '#155e7d',
    cursor: 'pointer',
    display: 'inline-block',
    fontSize: '13px',
    marginRight: '17px',
    textDecoration: 'none',
  },
  filterActive: {
    background: '#e8eef3',
    color: '#333',
    padding: '4px 5px',
  },
  searchInput: {
    border: '1px solid #c7c7c7',
    borderRadius: '0 0 3px 3px',
    boxSizing: 'border-box',
    color: '#555',
    fontSize: '16px',
    height: '32px',
    marginBottom: '14px',
    padding: '4px 12px',
    width: '100%',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(5, minmax(118px, 1fr))',
    columnGap: '28px',
    rowGap: '28px',
    minHeight: '320px',
  },
  paginationText: {
    textAlign: 'center',
    marginBottom: 0,
    marginTop: '24px',
    userSelect: 'none',
  },
  pageEnabled: {
    cursor: 'pointer',
    color: '#0055b3',
  },
  pageDisabled: {
    color: 'inherit',
  },
  empty: {
    gridColumn: '1 / -1',
    marginTop: '40px',
    textAlign: 'center',
  },
  createShop: {
    float: 'right',
    fontSize: '13px',
  },
  '@media(max-width: 991px)': {
    toolbarTop: {
      justifyContent: 'flex-start',
    },
    grid: {
      gridTemplateColumns: 'repeat(3, minmax(110px, 1fr))',
    },
  },
  '@media(max-width: 560px)': {
    grid: {
      gridTemplateColumns: 'repeat(2, minmax(110px, 1fr))',
    },
  },
});

const Wardrobe = props => {
  const s = useWardrobeStyles();
  const limit = getFlag('avatarPageInventoryLimit', 20);
  const characterStore = CharacterCustomizationStore.useContainer();
  const [inventory, setInventory] = useState(null);
  const [activeTab, setActiveTab] = useState(0);
  const [category, setCategory] = useState(wardrobeTabs[0].filters[0]);
  const [page, setPage] = useState(1);
  const [cursor, setCursor] = useState(null);
  const [locked, setLocked] = useState(false);
  const [query, setQuery] = useState('');

  const filteredItems = useMemo(() => {
    if (!inventory) return [];
    const normalized = query.trim().toLowerCase();
    if (!normalized) return inventory.data;
    return inventory.data.filter(v => v.Item.Name.toLowerCase().includes(normalized));
  }, [inventory, query]);

  const selectCategory = (tabIndex, filter) => {
    setActiveTab(tabIndex);
    setCursor(null);
    setPage(1);
    setInventory(null);
    setCategory(filter);
  }

  useEffect(() => {
    if (!characterStore.userId) return;
    if (locked) return;
    setLocked(true);
    getInventory({
      userId: characterStore.userId,
      limit,
      cursor,
      assetTypeId: category.id
    }).then(result => {
      if (result.Data) {
        setInventory({
          nextPageCursor: result.Data.nextPageCursor,
          previousPageCursor: result.Data.previousPageCursor,
          data: result.Data.Items,
        });
      }
    }).catch(e => {
      console.error('[error] getInventory() error', e);
      setInventory({
        nextPageCursor: null,
        previousPageCursor: null,
        data: [],
      });
    }).finally(() => {
      setLocked(false);
    });
  }, [cursor, category]);

  return <div>
    <div className={s.toolbarTop}>
      <p className={s.marketplaceText}>Explore the marketplace to find more clothes!</p>
      <Link href='/catalog'>
        <a className={s.getMore}>Get More</a>
      </Link>
    </div>
    <div className={s.tabsShell}>
      <div className={s.tabs}>
        {wardrobeTabs.map((tab, index) => {
          return <button
            type='button'
            key={tab.name}
            className={`${s.tab} ${activeTab === index ? s.tabActive : ''}`}
            onClick={() => {
              setActiveTab(index);
            }}>
            {tab.name}<span className={s.caret}>v</span>
          </button>
        })}
      </div>
    </div>
    <div className={s.dropdownTray}>
      {wardrobeTabs[activeTab].filters.map(filter => {
        const isSelected = filter.id === category.id;
        return <span
          key={filter.label}
          className={`${s.filter} ${isSelected ? s.filterActive : ''}`}
          onClick={() => selectCategory(activeTab, filter)}>
          {filter.label}
        </span>
      })}
      <span className={s.createShop}>
        <Link href='/catalog'><a>Shop</a></Link>
        {creatableAssets.includes(category.id) && <span> | <Link href='/develop'><a>Create</a></Link></span>}
      </span>
    </div>
    <input
      className={s.searchInput}
      value={query}
      placeholder='Filter items by name...'
      onChange={e => setQuery(e.currentTarget.value)}
    />
    <div className={s.grid}>
      {!inventory || locked ? <p className={s.empty}>Loading...</p> : filteredItems.length === 0 ? <p className={s.empty}>No items available</p> : filteredItems.map((v, i) => {
        return <WardrobeEntry key={v.Item.AssetId || i} assetId={v.Item.AssetId} name={v.Item.Name} assetTypeId={v.Item.AssetType} assetTypeName={assetTypes[v.Item.AssetType]}/>
      })}
    </div>
    {inventory && inventory.data.length > 0 && <p className={s.paginationText}>
      <span className={inventory.previousPageCursor === null ? s.pageDisabled : s.pageEnabled} onClick={() => {
        if (inventory.previousPageCursor === null) return;
        setCursor(inventory.previousPageCursor);
        setPage(page - 1);
      }}>Previous </span>
      <span className={s.pageDisabled}> {page} </span>
      <span className={inventory.nextPageCursor === null ? s.pageDisabled : s.pageEnabled} onClick={() => {
        if (inventory.nextPageCursor === null) return;
        setCursor(inventory.nextPageCursor);
        setPage(page + 1);
      }}> Next</span>
    </p>}
  </div>
}

export default Wardrobe;
