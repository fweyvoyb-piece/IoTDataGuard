// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract IoTDataGuardFHE is ZamaEthereumConfig {

    // Device structure definition
    struct DeviceData {
        string deviceName;                
        euint32 encryptedReading;         
        uint256 batteryLevel;             
        uint256 signalStrength;           
        string location;                  
        address owner;                    
        uint256 recordedAt;               
        uint32 decryptedReading;          
        bool isVerified;                  
    }

    // Mapping of device identifiers to device data
    mapping(string => DeviceData) public devices;

    // List of all device IDs
    string[] public deviceIds;

    // Event emitted when a new device data entry is created
    event DeviceDataCreated(string indexed deviceId, address indexed owner);

    // Event emitted when decryption is verified
    event DecryptionConfirmed(string indexed deviceId, uint32 decryptedValue);

    constructor() ZamaEthereumConfig() {}

    // Create new device data
    function registerDeviceData(
        string calldata deviceId,
        string calldata deviceName,
        externalEuint32 encryptedReading,
        bytes calldata inputProof,
        uint256 batteryLevel,
        uint256 signalStrength,
        string calldata location
    ) external {
        require(bytes(devices[deviceId].deviceName).length == 0, "Device already exists");

        require(FHE.isInitialized(FHE.fromExternal(encryptedReading, inputProof)), "Invalid encrypted reading");

        devices[deviceId] = DeviceData({
            deviceName: deviceName,
            encryptedReading: FHE.fromExternal(encryptedReading, inputProof),
            batteryLevel: batteryLevel,
            signalStrength: signalStrength,
            location: location,
            owner: msg.sender,
            recordedAt: block.timestamp,
            decryptedReading: 0,
            isVerified: false
        });

        FHE.allowThis(devices[deviceId].encryptedReading);
        FHE.makePubliclyDecryptable(devices[deviceId].encryptedReading);

        deviceIds.push(deviceId);

        emit DeviceDataCreated(deviceId, msg.sender);
    }

    // Verify decrypted reading
    function confirmDecryption(
        string calldata deviceId,
        bytes memory abiEncodedClearValue,
        bytes memory decryptionProof
    ) external {
        require(bytes(devices[deviceId].deviceName).length > 0, "Device does not exist");
        require(!devices[deviceId].isVerified, "Already verified");

        bytes32 ;
        ciphertexts[0] = FHE.toBytes32(devices[deviceId].encryptedReading);

        FHE.checkSignatures(ciphertexts, abiEncodedClearValue, decryptionProof);

        uint32 decodedValue = abi.decode(abiEncodedClearValue, (uint32));

        devices[deviceId].decryptedReading = decodedValue;
        devices[deviceId].isVerified = true;

        emit DecryptionConfirmed(deviceId, decodedValue);
    }

    // Retrieve encrypted reading
    function getEncryptedReading(string calldata deviceId) external view returns (euint32) {
        require(bytes(devices[deviceId].deviceName).length > 0, "Device does not exist");
        return devices[deviceId].encryptedReading;
    }

    // Retrieve full device data
    function getDeviceData(string calldata deviceId) external view returns (
        string memory deviceName,
        uint256 batteryLevel,
        uint256 signalStrength,
        string memory location,
        address owner,
        uint256 recordedAt,
        bool isVerified,
        uint32 decryptedReading
    ) {
        require(bytes(devices[deviceId].deviceName).length > 0, "Device does not exist");
        DeviceData storage data = devices[deviceId];

        return (
            data.deviceName,
            data.batteryLevel,
            data.signalStrength,
            data.location,
            data.owner,
            data.recordedAt,
            data.isVerified,
            data.decryptedReading
        );
    }

    // Retrieve all registered device IDs
    function getAllDeviceIds() external view returns (string[] memory) {
        return deviceIds;
    }

    // Utility function to check availability
    function isActive() public pure returns (bool) {
        return true;
    }

    // Update device location
    function updateLocation(string calldata deviceId, string calldata newLocation) external {
        require(bytes(devices[deviceId].deviceName).length > 0, "Device does not exist");
        require(msg.sender == devices[deviceId].owner, "Unauthorized");

        devices[deviceId].location = newLocation;
    }

    // Update battery level
    function updateBatteryLevel(string calldata deviceId, uint256 newLevel) external {
        require(bytes(devices[deviceId].deviceName).length > 0, "Device does not exist");
        require(msg.sender == devices[deviceId].owner, "Unauthorized");

        devices[deviceId].batteryLevel = newLevel;
    }

    // Update signal strength
    function updateSignalStrength(string calldata deviceId, uint256 newStrength) external {
        require(bytes(devices[deviceId].deviceName).length > 0, "Device does not exist");
        require(msg.sender == devices[deviceId].owner, "Unauthorized");

        devices[deviceId].signalStrength = newStrength;
    }

    // Remove a device (logical deletion)
    function removeDevice(string calldata deviceId) external {
        require(bytes(devices[deviceId].deviceName).length > 0, "Device does not exist");
        require(msg.sender == devices[deviceId].owner, "Unauthorized");

        delete devices[deviceId];
    }

    // Count of registered devices
    function deviceCount() external view returns (uint256) {
        return deviceIds.length;
    }

    // Retrieve multiple encrypted readings
    function getEncryptedReadingsBatch(string[] calldata ids) external view returns (euint32[] memory) {
        euint32[] memory readings = new euint32[](ids.length);
        for (uint256 i = 0; i < ids.length; i++) {
            readings[i] = devices[ids[i]].encryptedReading;
        }
        return readings;
    }

    // Retrieve multiple decrypted readings
    function getDecryptedReadingsBatch(string[] calldata ids) external view returns (uint32[] memory) {
        uint32[] memory readings = new uint32[](ids.length);
        for (uint256 i = 0; i < ids.length; i++) {
            readings[i] = devices[ids[i]].decryptedReading;
        }
        return readings;
    }

    // Reset verification status for a device
    function resetVerification(string calldata deviceId) external {
        require(bytes(devices[deviceId].deviceName).length > 0, "Device does not exist");
        require(msg.sender == devices[deviceId].owner, "Unauthorized");

        devices[deviceId].isVerified = false;
        devices[deviceId].decryptedReading = 0;
    }

    // Aggregate battery levels (sum) securely
    function aggregateBatteryLevels(string[] calldata ids) external view returns (uint256 totalBattery) {
        totalBattery = 0;
        for (uint256 i = 0; i < ids.length; i++) {
            totalBattery += devices[ids[i]].batteryLevel;
        }
    }

    // Aggregate signal strengths (sum) securely
    function aggregateSignalStrengths(string[] calldata ids) external view returns (uint256 totalSignal) {
        totalSignal = 0;
        for (uint256 i = 0; i < ids.length; i++) {
            totalSignal += devices[ids[i]].signalStrength;
        }
    }
}
