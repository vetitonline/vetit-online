import React,{useState} from 'react';
import {View,Text,Pressable} from 'react-native';
import {marketplaceDestinations,type MarketplaceDestinationKey} from '../../src/lib/marketplace/navigation.js';
import {ProductPhoto} from './ProductPhoto';
import {discoveryImageSource} from './discovery-images';
export function MarketplaceShortcuts({onNavigate,language='en'}:{onNavigate:(key:MarketplaceDestinationKey)=>void;language?:string}){
 return <View style={{flexDirection:'row',flexWrap:'wrap',gap:12,marginVertical:16}}>
  {marketplaceDestinations(language).map(tile=><Shortcut key={tile.key} tile={tile} onNavigate={onNavigate}/>)}
 </View>;
}
function Shortcut({tile,onNavigate}:{tile:ReturnType<typeof marketplaceDestinations>[number];onNavigate:(key:MarketplaceDestinationKey)=>void}){
 const [imageLoaded,setImageLoaded]=useState(false);
 return <Pressable testID={`home-shortcut-${tile.key}-${imageLoaded?'loaded':'pending'}`} accessibilityRole="button" accessibilityLabel={tile.title}
   onPress={()=>onNavigate(tile.key)} style={{flexBasis:'46%',flexGrow:1,minWidth:140,borderWidth:1,borderColor:'#ded8e8',borderRadius:14,overflow:'hidden'}}>
   <ProductPhoto asset={discoveryImageSource(tile.art)} onImageLoad={()=>setImageLoaded(true)} label={tile.title} fallback={tile.title} style={{width:'100%',height:88}}/>
   <Text style={{fontWeight:'700',padding:10}}>{tile.title}</Text><Text style={{paddingHorizontal:10,paddingBottom:12}}>{tile.description}</Text>
  </Pressable>;
}
